package main

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"reflect"
	"regexp"
	"strings"
	"time"
)

var uuidRe = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

const (
	maxReportBytes = 2 << 20
	maxAnnexBytes  = 4 << 20
	maxAnnexes     = 40
	keepVersions   = 30
)

var statusOrder = map[string][]string{
	"dictado":   {"preguntas", "borrador"},
	"preguntas": {"dictado", "borrador"},
	"borrador":  {"dictado", "revisado"},
	"revisado":  {"borrador"},
}

func canMove(from, to string) bool {
	if from == to {
		return true
	}
	for _, s := range statusOrder[from] {
		if s == to {
			return true
		}
	}
	return false
}

type rData struct {
	ID              string `json:"id"`
	CaseID          string `json:"caseId"`
	TemplateID      string `json:"templateId"`
	TemplateVersion string `json:"templateVersion"`
	Mode            string `json:"mode"`
	Status          string `json:"status"`
	Number          string `json:"number"`
	Me              struct {
		Name string `json:"name"`
	} `json:"me"`
	Team []struct {
		Status string `json:"status"`
	} `json:"team"`
	Sections []struct {
		ID     string            `json:"id"`
		Text   string            `json:"text"`
		Fields map[string]string `json:"fields"`
		Rows   [][]string        `json:"rows"`
	} `json:"sections"`
	Pending []struct {
		Text string `json:"text"`
		Done bool   `json:"done"`
	} `json:"pending"`
	Annexes []struct {
		ID string `json:"id"`
	} `json:"annexes"`
}

// unresolved devuelve todo lo que impide marcar el informe como revisado (la misma regla que ve la usuaria, aplicada en el servidor).
func unresolved(d *rData, t *Template) []string {
	out := []string{}
	if strings.TrimSpace(d.Number) == "" {
		out = append(out, "Falta el número de informe")
	}
	if strings.TrimSpace(d.Me.Name) == "" {
		out = append(out, "Falta el nombre de quien firma")
	}
	tok := func(s string) int { return strings.Count(s, pending) + strings.Count(s, savryPending) }
	for _, s := range d.Sections {
		n := tok(s.Text)
		for _, v := range s.Fields {
			n += tok(v)
		}
		for _, r := range s.Rows {
			for _, c := range r {
				n += tok(c)
			}
		}
		if n > 0 {
			title := s.ID
			if sec := t.section(s.ID); sec != nil {
				title = sec.Title
			}
			out = append(out, title+": datos por confirmar")
		}
	}
	for _, p := range d.Pending {
		if !p.Done {
			out = append(out, p.Text)
		}
	}
	if d.Mode == "acompanada" {
		for _, m := range d.Team {
			if m.Status == "pendiente" {
				out = append(out, "Hay aportes de otras profesionales pendientes")
				break
			}
		}
	}
	return out
}

func sameContent(a, b []byte) bool {
	var x, y map[string]any
	if json.Unmarshal(a, &x) != nil || json.Unmarshal(b, &y) != nil {
		return false
	}
	delete(x, "updatedAt")
	delete(y, "updatedAt")
	return reflect.DeepEqual(x, y)
}

type reportView struct {
	ID        string          `json:"id"`
	CaseID    string          `json:"caseId"`
	Rev       int             `json:"rev"`
	UpdatedAt time.Time       `json:"updatedAt"`
	Data      json.RawMessage `json:"data"`
}

func notFound(w http.ResponseWriter) { fail(w, http.StatusNotFound, "no_encontrado", "no encontrado") }

func pathID(w http.ResponseWriter, r *http.Request, name string) (string, bool) {
	id := r.PathValue(name)
	if !uuidRe.MatchString(id) {
		fail(w, http.StatusBadRequest, "id", "identificador inválido")
		return "", false
	}
	return id, true
}

func (s *server) dbFail(w http.ResponseWriter, err error) {
	if errors.Is(err, sql.ErrNoRows) {
		notFound(w)
		return
	}
	fail(w, http.StatusInternalServerError, "base_de_datos", "no se pudo guardar o leer los datos")
}

// ---------- casos ----------

func (s *server) listCases(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.QueryContext(r.Context(), `SELECT id, alias, expediente FROM cases WHERE owner = $1 ORDER BY created_at`, r.Header.Get("X-User"))
	if err != nil {
		s.dbFail(w, err)
		return
	}
	defer rows.Close()
	out := []map[string]string{}
	for rows.Next() {
		var id, alias, exp string
		rows.Scan(&id, &alias, &exp)
		out = append(out, map[string]string{"id": id, "alias": alias, "expediente": exp})
	}
	writeJSON(w, 200, out)
}

func (s *server) putCase(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r, "id")
	if !ok {
		return
	}
	var in struct{ Alias, Expediente string }
	r.Body = http.MaxBytesReader(w, r.Body, 8<<10)
	if json.NewDecoder(r.Body).Decode(&in) != nil || strings.TrimSpace(in.Alias) == "" || strings.TrimSpace(in.Expediente) == "" || runes(in.Alias) > 120 || runes(in.Expediente) > 80 {
		fail(w, http.StatusBadRequest, "validacion", "alias y expediente son obligatorios")
		return
	}
	owner := r.Header.Get("X-User")
	res, err := s.db.ExecContext(r.Context(), `INSERT INTO cases (id, owner, alias, expediente) VALUES ($1, $2, $3, $4)
		ON CONFLICT (id) DO UPDATE SET alias = EXCLUDED.alias, expediente = EXCLUDED.expediente, updated_at = now() WHERE cases.owner = EXCLUDED.owner`,
		id, owner, strings.TrimSpace(in.Alias), strings.TrimSpace(in.Expediente))
	if err != nil {
		s.dbFail(w, err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		notFound(w) // el id existe pero es de otra usuaria: no se revela
		return
	}
	writeJSON(w, 200, map[string]string{"id": id, "alias": strings.TrimSpace(in.Alias), "expediente": strings.TrimSpace(in.Expediente)})
}

// ---------- informes ----------

func (s *server) listReports(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.QueryContext(r.Context(), `SELECT id, case_id, rev, updated_at, data FROM reports WHERE owner = $1 ORDER BY updated_at DESC LIMIT 500`, r.Header.Get("X-User"))
	if err != nil {
		s.dbFail(w, err)
		return
	}
	defer rows.Close()
	out := []reportView{}
	for rows.Next() {
		var v reportView
		var d []byte
		rows.Scan(&v.ID, &v.CaseID, &v.Rev, &v.UpdatedAt, &d)
		v.Data = d
		out = append(out, v)
	}
	writeJSON(w, 200, out)
}

func (s *server) getReport(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r, "id")
	if !ok {
		return
	}
	var v reportView
	var d []byte
	err := s.db.QueryRowContext(r.Context(), `SELECT id, case_id, rev, updated_at, data FROM reports WHERE id = $1 AND owner = $2`, id, r.Header.Get("X-User")).Scan(&v.ID, &v.CaseID, &v.Rev, &v.UpdatedAt, &d)
	if err != nil {
		s.dbFail(w, err)
		return
	}
	v.Data = d
	writeJSON(w, 200, v)
}

func (s *server) putReport(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r, "id")
	if !ok {
		return
	}
	owner := r.Header.Get("X-User")
	r.Body = http.MaxBytesReader(w, r.Body, maxReportBytes)
	var in struct {
		BaseRev int             `json:"baseRev"`
		CaseID  string          `json:"caseId"`
		Data    json.RawMessage `json:"data"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || !uuidRe.MatchString(in.CaseID) || in.BaseRev < 0 {
		fail(w, http.StatusBadRequest, "solicitud", "solicitud inválida")
		return
	}
	var d rData
	if json.Unmarshal(in.Data, &d) != nil || d.ID != id || d.CaseID != in.CaseID {
		fail(w, http.StatusBadRequest, "validacion", "los datos del informe no coinciden")
		return
	}
	t := s.cat.byID[d.TemplateID]
	if t == nil || d.TemplateVersion != t.Version {
		fail(w, http.StatusBadRequest, "validacion", "plantilla o versión desconocida")
		return
	}
	if _, ok := statusOrder[d.Status]; !ok || (d.Mode != "sola" && d.Mode != "acompanada") {
		fail(w, http.StatusBadRequest, "validacion", "estado o modalidad inválidos")
		return
	}
	for _, sec := range d.Sections {
		if t.section(sec.ID) == nil {
			fail(w, http.StatusBadRequest, "validacion", "sección desconocida")
			return
		}
	}
	if len(d.Annexes) > maxAnnexes {
		fail(w, http.StatusBadRequest, "validacion", "demasiados anexos")
		return
	}

	tx, err := s.db.BeginTx(r.Context(), nil)
	if err != nil {
		s.dbFail(w, err)
		return
	}
	defer tx.Rollback()
	var own int
	if err := tx.QueryRow(`SELECT count(*) FROM cases WHERE id = $1 AND owner = $2`, in.CaseID, owner).Scan(&own); err != nil || own == 0 {
		notFound(w)
		return
	}
	var curOwner, curStatus, curTpl, curVer, curCase string
	var curRev int
	var curData []byte
	err = tx.QueryRow(`SELECT owner, status, template_id, template_version, case_id, rev, data FROM reports WHERE id = $1 FOR UPDATE`, id).Scan(&curOwner, &curStatus, &curTpl, &curVer, &curCase, &curRev, &curData)
	exists := err == nil
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		s.dbFail(w, err)
		return
	}
	if exists && curOwner != owner {
		notFound(w)
		return
	}
	for _, a := range d.Annexes {
		var n int
		tx.QueryRow(`SELECT count(*) FROM annexes WHERE id = $1 AND report_id = $2 AND owner = $3`, a.ID, id, owner).Scan(&n)
		if n == 0 {
			fail(w, http.StatusUnprocessableEntity, "anexo", "un anexo no se subió todavía")
			return
		}
	}
	var rev int
	var updated time.Time
	if !exists {
		if in.BaseRev != 0 || d.Status != "dictado" {
			fail(w, http.StatusBadRequest, "validacion", "un informe nuevo empieza en dictado y sin revisión previa")
			return
		}
		rev = 1
		err = tx.QueryRow(`INSERT INTO reports (id, case_id, owner, template_id, template_version, status, rev, data) VALUES ($1,$2,$3,$4,$5,$6,1,$7::jsonb) RETURNING updated_at`,
			id, in.CaseID, owner, t.ID, t.Version, d.Status, string(in.Data)).Scan(&updated)
	} else {
		if in.BaseRev != curRev {
			if sameContent(in.Data, curData) { // reintento de un guardado que ya se aplicó
				tx.Commit()
				writeJSON(w, 200, map[string]any{"id": id, "rev": curRev})
				return
			}
			var cur json.RawMessage = curData
			writeJSON(w, http.StatusConflict, map[string]any{"code": "conflicto", "error": "el informe cambió en otro lugar", "current": map[string]any{"rev": curRev, "data": cur}})
			return
		}
		if t.ID != curTpl || t.Version != curVer || in.CaseID != curCase {
			fail(w, http.StatusBadRequest, "validacion", "no se puede cambiar el caso ni la plantilla de un informe")
			return
		}
		if !canMove(curStatus, d.Status) {
			fail(w, http.StatusUnprocessableEntity, "estado", "transición de estado no permitida")
			return
		}
		if d.Status == "revisado" && curStatus == "revisado" && !sameContent(in.Data, curData) {
			fail(w, http.StatusUnprocessableEntity, "reabrir", "editar un informe revisado lo vuelve a borrador")
			return
		}
		if d.Status == "revisado" && curStatus != "revisado" {
			if left := unresolved(&d, t); len(left) > 0 {
				writeJSON(w, http.StatusUnprocessableEntity, map[string]any{"code": "pendientes", "error": "aún hay pendientes", "pending": left})
				return
			}
		}
		rev = curRev + 1
		err = tx.QueryRow(`UPDATE reports SET status = $2, rev = $3, data = $4::jsonb, updated_at = now() WHERE id = $1 RETURNING updated_at`, id, d.Status, rev, string(in.Data)).Scan(&updated)
	}
	if err != nil {
		s.dbFail(w, err)
		return
	}
	if _, err := tx.Exec(`INSERT INTO report_versions (report_id, rev, status, data) VALUES ($1,$2,$3,$4::jsonb)`, id, rev, d.Status, string(in.Data)); err != nil {
		s.dbFail(w, err)
		return
	}
	tx.Exec(`DELETE FROM report_versions WHERE report_id = $1 AND rev <= $2`, id, rev-keepVersions)
	tx.Exec(`UPDATE cases SET updated_at = now() WHERE id = $1`, in.CaseID)
	if err := tx.Commit(); err != nil {
		s.dbFail(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"id": id, "rev": rev, "updatedAt": updated})
}

func (s *server) deleteReport(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r, "id")
	if !ok {
		return
	}
	res, err := s.db.ExecContext(r.Context(), `DELETE FROM reports WHERE id = $1 AND owner = $2`, id, r.Header.Get("X-User"))
	if err != nil {
		s.dbFail(w, err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		notFound(w)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *server) versions(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r, "id")
	if !ok {
		return
	}
	var own int
	if err := s.db.QueryRowContext(r.Context(), `SELECT count(*) FROM reports WHERE id = $1 AND owner = $2`, id, r.Header.Get("X-User")).Scan(&own); err != nil || own == 0 {
		notFound(w)
		return
	}
	rows, err := s.db.QueryContext(r.Context(), `SELECT rev, status, saved_at FROM report_versions WHERE report_id = $1 ORDER BY rev DESC`, id)
	if err != nil {
		s.dbFail(w, err)
		return
	}
	defer rows.Close()
	out := []map[string]any{}
	for rows.Next() {
		var rev int
		var st string
		var at time.Time
		rows.Scan(&rev, &st, &at)
		out = append(out, map[string]any{"rev": rev, "status": st, "savedAt": at})
	}
	writeJSON(w, 200, out)
}

// ---------- anexos ----------

func sniffImage(b []byte) string {
	switch {
	case len(b) > 8 && bytes.HasPrefix(b, []byte{0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A}):
		return "image/png"
	case len(b) > 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF:
		return "image/jpeg"
	}
	return ""
}

func (s *server) putAnnex(w http.ResponseWriter, r *http.Request) {
	rid, ok := pathID(w, r, "id")
	if !ok {
		return
	}
	aid, ok := pathID(w, r, "aid")
	if !ok {
		return
	}
	owner := r.Header.Get("X-User")
	r.Body = http.MaxBytesReader(w, r.Body, maxAnnexBytes+(256<<10))
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		fail(w, http.StatusRequestEntityTooLarge, "tamano", "la foto supera 4 MB")
		return
	}
	f, _, err := r.FormFile("file")
	if err != nil {
		fail(w, http.StatusBadRequest, "solicitud", "falta el archivo")
		return
	}
	defer f.Close()
	data, _ := io.ReadAll(io.LimitReader(f, maxAnnexBytes+1))
	if len(data) > maxAnnexBytes {
		fail(w, http.StatusRequestEntityTooLarge, "tamano", "la foto supera 4 MB")
		return
	}
	ct := sniffImage(data)
	if ct == "" {
		fail(w, http.StatusUnsupportedMediaType, "formato", "solo se admiten fotos PNG o JPG")
		return
	}
	var n int
	if err := s.db.QueryRowContext(r.Context(), `SELECT count(*) FROM reports WHERE id = $1 AND owner = $2`, rid, owner).Scan(&n); err != nil || n == 0 {
		notFound(w)
		return
	}
	var count int
	s.db.QueryRowContext(r.Context(), `SELECT count(*) FROM annexes WHERE report_id = $1`, rid).Scan(&count)
	sum := sha256.Sum256(data)
	_, err = s.db.ExecContext(r.Context(), `INSERT INTO annexes (id, report_id, owner, content_type, size, sha256, bytes)
		SELECT $1, $2, $3, $4, $5, $6, $7 WHERE $8::int < $9::int OR EXISTS (SELECT 1 FROM annexes WHERE id = $1)
		ON CONFLICT (id) DO UPDATE SET content_type = EXCLUDED.content_type, size = EXCLUDED.size, sha256 = EXCLUDED.sha256, bytes = EXCLUDED.bytes WHERE annexes.owner = EXCLUDED.owner AND annexes.report_id = EXCLUDED.report_id`,
		aid, rid, owner, ct, len(data), hex.EncodeToString(sum[:]), data, count, maxAnnexes)
	if err != nil {
		s.dbFail(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"id": aid, "size": len(data), "contentType": ct})
}

func (s *server) getAnnex(w http.ResponseWriter, r *http.Request) {
	rid, ok := pathID(w, r, "id")
	if !ok {
		return
	}
	aid, ok := pathID(w, r, "aid")
	if !ok {
		return
	}
	var ct string
	var data []byte
	err := s.db.QueryRowContext(r.Context(), `SELECT content_type, bytes FROM annexes WHERE id = $1 AND report_id = $2 AND owner = $3`, aid, rid, r.Header.Get("X-User")).Scan(&ct, &data)
	if err != nil {
		s.dbFail(w, err)
		return
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Disposition", `inline; filename="anexo"`)
	w.Write(data)
}

func (s *server) deleteAnnex(w http.ResponseWriter, r *http.Request) {
	rid, ok := pathID(w, r, "id")
	if !ok {
		return
	}
	aid, ok := pathID(w, r, "aid")
	if !ok {
		return
	}
	res, err := s.db.ExecContext(r.Context(), `DELETE FROM annexes WHERE id = $1 AND report_id = $2 AND owner = $3`, aid, rid, r.Header.Get("X-User"))
	if err != nil {
		s.dbFail(w, err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		notFound(w)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
