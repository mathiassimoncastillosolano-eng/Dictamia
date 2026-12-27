package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"math"
	"os"
	"strings"
	"time"
)

// wavTone genera un WAV de 1 segundo (tono de 440 Hz) para comprobar que el endpoint de audio responde.
func wavTone() []byte {
	const rate = 16000
	var pcm bytes.Buffer
	for i := 0; i < rate; i++ {
		binary.Write(&pcm, binary.LittleEndian, int16(8000*math.Sin(2*math.Pi*440*float64(i)/rate)))
	}
	var b bytes.Buffer
	b.WriteString("RIFF")
	binary.Write(&b, binary.LittleEndian, uint32(36+pcm.Len()))
	b.WriteString("WAVEfmt ")
	binary.Write(&b, binary.LittleEndian, uint32(16))
	binary.Write(&b, binary.LittleEndian, uint16(1))
	binary.Write(&b, binary.LittleEndian, uint16(1))
	binary.Write(&b, binary.LittleEndian, uint32(rate))
	binary.Write(&b, binary.LittleEndian, uint32(rate*2))
	binary.Write(&b, binary.LittleEndian, uint16(2))
	binary.Write(&b, binary.LittleEndian, uint16(16))
	b.WriteString("data")
	binary.Write(&b, binary.LittleEndian, uint32(pcm.Len()))
	b.Write(pcm.Bytes())
	return b.Bytes()
}

// runSmoke prueba contra OpenAI REAL (o contra OPENAI_BASE_URL) las tres llamadas que usa la aplicación, con datos inventados.
// Uso: OPENAI_API_KEY=... ./dictamia smoke
func runSmoke() int {
	cfg := Config{APIKey: os.Getenv("OPENAI_API_KEY"), Model: env("OPENAI_MODEL", "gpt-4o-mini"), TranscribeModel: env("OPENAI_TRANSCRIBE_MODEL", "gpt-4o-transcribe"), BaseURL: strings.TrimRight(env("OPENAI_BASE_URL", "https://api.openai.com/v1"), "/")}
	if cfg.APIKey == "" {
		fmt.Println("Falta OPENAI_API_KEY")
		return 2
	}
	cat, err := loadCatalog()
	if err != nil {
		fmt.Println("catálogo:", err)
		return 1
	}
	ai := newOpenAI(cfg)
	fmt.Printf("Modelo de redacción: %s · modelo de transcripción: %s\n", cfg.Model, cfg.TranscribeModel)
	fails := 0
	check := func(name string, err error, detail string) {
		if err != nil {
			fails++
			fmt.Printf("FALLA  %s: %v\n", name, err)
			return
		}
		fmt.Printf("OK     %s %s\n", name, detail)
	}
	t := cat.byID["regimen-visitas-razon"]
	req := &request{Template: t.ID, Mode: "sola", Story: "Hoy 12 de marzo visité el domicilio. La madre dijo que el padre no recoge a los niños los sábados. Los niños estaban bien.", Facts: map[string]string{"expediente": "000-2026"}}
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()

	var q struct {
		Questions []string `json:"questions"`
	}
	err = ai.JSON(ctx, system, "Haz entre 2 y 5 preguntas breves.\n"+describe(t, nil)+caseContext(req), "preguntas", questionsSchema(), &q)
	if err == nil && len(q.Questions) == 0 {
		err = errors.New("no devolvió preguntas")
	}
	check("preguntas (salida estructurada)", err, fmt.Sprintf("→ %d preguntas", len(q.Questions)))

	var raw rawDraft
	err = ai.JSON(ctx, system, "Escribe SOLO estas secciones:\n"+describe(t, nil)+caseContext(req), "informe", draftSchema(), &raw)
	var out DraftOut
	if err == nil {
		out = normalize(t, raw, nil, req.Facts)
		if len(out.Sections) != len(t.Sections) {
			err = fmt.Errorf("secciones %d, esperadas %d", len(out.Sections), len(t.Sections))
		}
	}
	check("redacción (esquema estricto y estructura de la plantilla)", err, fmt.Sprintf("→ %d secciones, %d pendientes", len(out.Sections), len(out.Pending)))

	text, err := ai.Transcribe(ctx, wavTone(), "audio.wav", "audio/wav")
	detail := fmt.Sprintf("→ el servicio respondió (texto: %q; un tono sin voz suele devolver vacío)", text)
	check("transcripción (WAV de prueba)", err, detail)
	if fails > 0 {
		fmt.Printf("\n%d verificación(es) fallaron. Revisa la clave, el modelo y los permisos de tu cuenta.\n", fails)
		return 1
	}
	fmt.Println("\nTodo respondió bien.")
	return 0
}
