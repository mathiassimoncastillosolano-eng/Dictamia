package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"
)

type SectionOut struct {
	ID      string            `json:"id"`
	Text    string            `json:"text"`
	Fields  map[string]string `json:"fields"`
	Rows    [][]string        `json:"rows"`
	Sources []string          `json:"sources"`
}

type DraftOut struct {
	Template string       `json:"template"`
	Version  string       `json:"version"`
	Sections []SectionOut `json:"sections"`
	Pending  []string     `json:"pending"`
	Demo     bool         `json:"demo"`
}

// rawDraft es lo que devuelve el modelo (esquema estricto: todos los campos presentes).
type rawDraft struct {
	Pending  []string `json:"pending"`
	Sections []struct {
		ID     string                        `json:"id"`
		Text   string                        `json:"text"`
		Fields []struct{ Key, Value string } `json:"fields"`
		Rows   []struct {
			Cells []string `json:"cells"`
		} `json:"rows"`
		Sources []string `json:"sources"`
	} `json:"sections"`
}

func strArr() map[string]any {
	return map[string]any{"type": "array", "items": map[string]any{"type": "string"}}
}

func obj(props map[string]any, required ...string) map[string]any {
	return map[string]any{"type": "object", "additionalProperties": false, "required": required, "properties": props}
}

func draftSchema() map[string]any {
	field := obj(map[string]any{"key": map[string]any{"type": "string"}, "value": map[string]any{"type": "string"}}, "key", "value")
	row := obj(map[string]any{"cells": strArr()}, "cells")
	sec := obj(map[string]any{
		"id": map[string]any{"type": "string"}, "text": map[string]any{"type": "string"},
		"fields": map[string]any{"type": "array", "items": field}, "rows": map[string]any{"type": "array", "items": row}, "sources": strArr(),
	}, "id", "text", "fields", "rows", "sources")
	return obj(map[string]any{"pending": strArr(), "sections": map[string]any{"type": "array", "items": sec}}, "pending", "sections")
}

func questionsSchema() map[string]any {
	return obj(map[string]any{"questions": map[string]any{"type": "array", "maxItems": 5, "items": map[string]any{"type": "string"}}}, "questions")
}

var savryIDs = map[string]bool{"factores-de-riesgo-historicos": true, "factores-de-riesgo-sociales-contextuales": true, "factores-de-riesgo-individuales": true, "factores-de-proteccion": true, "cuadro-de-valoracion-de-factores": true, "resumen-de-riesgo-final": true}

const savryPending = "[Pendiente de validación profesional]"

// prose indica si la sección lleva texto propio (no es encabezado, tabla ni anexo).
func prose(sec *Section) bool { return !sec.Container && sec.Table == nil && !sec.Attach }

func placeholder(sec *Section) SectionOut {
	o := SectionOut{ID: sec.ID, Fields: map[string]string{}, Rows: [][]string{}, Sources: []string{}}
	if prose(sec) {
		o.Text = pending
	}
	if sec.Table != nil {
		switch sec.Table.Kind {
		case "ficha":
			for _, f := range sec.Table.Fields {
				o.Fields[f.Key] = pending
			}
		case "grid":
			row := make([]string, sec.Table.columnCount())
			for i := range row {
				row[i] = pending
			}
			o.Rows = [][]string{row}
		}
	}
	return o
}

// normalize deja el borrador exactamente con la estructura de la plantilla: orden, campos y columnas.
func normalize(t *Template, raw rawDraft, only map[string]bool, facts map[string]string) DraftOut {
	byID := map[string]int{}
	for i, s := range raw.Sections {
		if _, dup := byID[s.ID]; !dup {
			byID[s.ID] = i
		}
	}
	// Solo cuenta como validado el registro que la profesional confirmó y firmó con su nombre.
	savry := facts["savry.validado"] == "sí" && strings.TrimSpace(facts["savry.responsable"]) != ""
	out := DraftOut{Template: t.ID, Version: t.Version, Sections: []SectionOut{}, Pending: []string{}}
	for _, p := range raw.Pending {
		if len(out.Pending) < 30 && strings.TrimSpace(p) != "" {
			out.Pending = append(out.Pending, strings.TrimSpace(p))
		}
	}
	for i := range t.Sections {
		sec := &t.Sections[i]
		if len(only) > 0 && !only[sec.ID] {
			continue
		}
		o := placeholder(sec)
		if idx, ok := byID[sec.ID]; ok {
			r := raw.Sections[idx]
			if prose(sec) && strings.TrimSpace(r.Text) != "" {
				o.Text = strings.TrimSpace(r.Text)
			}
			if sec.Table != nil && sec.Table.Kind == "ficha" {
				got := map[string]string{}
				for _, f := range r.Fields {
					got[f.Key] = strings.TrimSpace(f.Value)
				}
				for _, f := range sec.Table.Fields {
					if v := got[f.Key]; v != "" {
						o.Fields[f.Key] = v
					}
				}
			}
			if sec.Table != nil && sec.Table.Kind == "grid" && len(r.Rows) > 0 {
				n := sec.Table.columnCount()
				o.Rows = [][]string{}
				for _, row := range r.Rows {
					if len(o.Rows) >= 40 {
						break
					}
					cells := make([]string, n)
					for c := range cells {
						cells[c] = pending
						if c < len(row.Cells) && strings.TrimSpace(row.Cells[c]) != "" {
							cells[c] = strings.TrimSpace(row.Cells[c])
						}
					}
					o.Rows = append(o.Rows, cells)
				}
			}
			for _, src := range r.Sources {
				if len(o.Sources) < 6 && strings.TrimSpace(src) != "" {
					o.Sources = append(o.Sources, strings.TrimSpace(src))
				}
			}
		} else {
			out.Pending = append(out.Pending, "Falta redactar: "+sec.Title)
		}
		// La valoración SAVRY solo puede venir de registros validados por la profesional.
		if t.ID == "infraccion-con-savry" && savryIDs[sec.ID] && !savry {
			for k := range o.Fields {
				o.Fields[k] = savryPending
			}
			for _, row := range o.Rows {
				for c := 1; c < len(row); c++ {
					row[c] = savryPending
				}
			}
			if o.Text != "" {
				o.Text = savryPending
			}
		}
		out.Sections = append(out.Sections, o)
	}
	return out
}

func (s *server) draft(w http.ResponseWriter, r *http.Request) {
	in, t, ok := s.decode(w, r)
	if !ok {
		return
	}
	only := map[string]bool{}
	for _, id := range in.Only {
		only[id] = true
	}
	if s.cfg.Demo {
		out := normalize(t, rawDraft{}, only, in.Facts)
		for i := range out.Sections {
			sec := t.section(out.Sections[i].ID)
			if prose(sec) {
				out.Sections[i].Text = "[Demostración] Texto de ejemplo para «" + sec.Title + "». Aquí irá la redacción generada."
				out.Sections[i].Sources = []string{"relato"}
			}
		}
		out.Pending = append(out.Pending, "Modo demostración: este texto no fue generado con datos reales.")
		out.Demo = true
		writeJSON(w, 200, out)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 85*time.Second)
	defer cancel()
	user := fmt.Sprintf("Informe: %s (plantilla %s v%s).\n%s\nEscribe SOLO estas secciones, con estos id exactos y este orden:\n%s\nPara cada sección: «text» es texto plano con párrafos separados por una línea en blanco (vacío si la sección es solo una tabla o un encabezado); «fields» lista los campos de las fichas (key y value); «rows» las filas de las tablas, con una celda por columna; «sources» indica de dónde sale (por ejemplo «relato», «respuesta: …», «equipo»). En «pending» lista lo que falte o requiera validación.\n%s",
		t.Name, t.ID, t.Version, rules[t.ID], describe(t, only), caseContext(in))
	var raw rawDraft
	if err := s.ai.JSON(ctx, system, user, "informe", draftSchema(), &raw); err != nil {
		aiFail(w, err, "no se pudo redactar el informe")
		return
	}
	writeJSON(w, 200, normalize(t, raw, only, in.Facts))
}

func (s *server) questions(w http.ResponseWriter, r *http.Request) {
	in, t, ok := s.decode(w, r)
	if !ok {
		return
	}
	if s.cfg.Demo {
		writeJSON(w, 200, map[string]any{"questions": []string{"[Demostración] ¿Cuál es la fecha de la diligencia?", "[Demostración] ¿Quiénes estuvieron presentes?", "[Demostración] ¿Hay algún acuerdo confirmado por las partes?"}, "demo": true})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 80*time.Second)
	defer cancel()
	user := fmt.Sprintf("Informe: %s.\n%s\nSecciones del informe:\n%s\nLee el relato y haz entre 2 y 5 preguntas breves y concretas sobre los datos esenciales de estas secciones que falten o estén poco claros. No repitas lo ya dicho ni preguntes cosas que ya constan.\n%s",
		t.Name, rules[t.ID], describe(t, nil), caseContext(in))
	var out struct {
		Questions []string `json:"questions"`
	}
	if err := s.ai.JSON(ctx, system, user, "preguntas", questionsSchema(), &out); err != nil {
		aiFail(w, err, "no se pudieron generar las preguntas")
		return
	}
	qs := []string{}
	for _, q := range out.Questions {
		if q = strings.TrimSpace(q); q != "" && len(qs) < 5 {
			qs = append(qs, q)
		}
	}
	writeJSON(w, 200, map[string]any{"questions": qs, "demo": false})
}

// ---------- transcripción ----------

const maxAudio = 24 << 20

func sniffAudio(b []byte) (ext, mime string) {
	switch {
	case len(b) > 4 && b[0] == 0x1A && b[1] == 0x45 && b[2] == 0xDF && b[3] == 0xA3:
		return "webm", "audio/webm"
	case len(b) > 4 && string(b[:4]) == "OggS":
		return "ogg", "audio/ogg"
	case len(b) > 12 && string(b[:4]) == "RIFF" && string(b[8:12]) == "WAVE":
		return "wav", "audio/wav"
	case len(b) > 3 && (string(b[:3]) == "ID3" || (b[0] == 0xFF && b[1]&0xE0 == 0xE0)):
		return "mp3", "audio/mpeg"
	case len(b) > 12 && string(b[4:8]) == "ftyp":
		return "m4a", "audio/mp4"
	}
	return "", ""
}

func (s *server) transcribe(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, maxAudio+(1<<20))
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		fail(w, http.StatusRequestEntityTooLarge, "tamano", "el audio es demasiado grande (máximo 24 MB)")
		return
	}
	f, _, err := r.FormFile("audio")
	if err != nil {
		fail(w, http.StatusBadRequest, "solicitud", "falta el archivo de audio")
		return
	}
	defer f.Close()
	buf := make([]byte, maxAudio+1)
	n, _ := readFull(f, buf)
	if n > maxAudio {
		fail(w, http.StatusRequestEntityTooLarge, "tamano", "el audio es demasiado grande (máximo 24 MB)")
		return
	}
	data := buf[:n]
	ext, mime := sniffAudio(data)
	if ext == "" {
		fail(w, http.StatusUnsupportedMediaType, "formato", "formato de audio no admitido (usa webm, ogg, wav, mp3 o m4a)")
		return
	}
	if s.cfg.Demo {
		writeJSON(w, 200, map[string]any{"text": "(Texto de demostración) Hoy realicé la visita al domicilio y conversé con las personas presentes.", "demo": true})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 85*time.Second)
	defer cancel()
	text, err := s.ai.Transcribe(ctx, data, "audio."+ext, mime)
	if err != nil {
		aiFail(w, err, "el servicio de transcripción falló, inténtalo de nuevo")
		return
	}
	if strings.TrimSpace(text) == "" {
		fail(w, http.StatusUnprocessableEntity, "sin_voz", "no se detectó voz en el audio")
		return
	}
	writeJSON(w, 200, map[string]any{"text": strings.TrimSpace(text), "demo": false})
}

func readFull(r interface{ Read([]byte) (int, error) }, b []byte) (int, error) {
	n := 0
	for n < len(b) {
		m, err := r.Read(b[n:])
		n += m
		if err != nil {
			return n, err
		}
	}
	return n, nil
}

var _ = json.Marshal
