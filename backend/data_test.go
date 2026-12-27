package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"
)

func uid() string {
	b := make([]byte, 16)
	rand.Read(b)
	b[6] = b[6]&0x0f | 0x40
	b[8] = b[8]&0x3f | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:])
}

func rj(id, caseID, status string, mut func(map[string]any)) string {
	m := map[string]any{"id": id, "caseId": caseID, "templateId": "seguimiento-caso", "templateVersion": "1.0", "mode": "sola", "me": map[string]string{"name": "Ana", "discipline": "TS"},
		"team": []any{}, "informants": []any{}, "fragments": []any{}, "asked": false, "answers": []any{}, "number": "", "sections": nil, "pending": []any{}, "annexes": []any{},
		"status": status, "updatedAt": 1, "demo": false}
	if mut != nil {
		mut(m)
	}
	b, _ := json.Marshal(m)
	return string(b)
}

func put(e *tenv, id, caseID string, base int, data string) *rec {
	return wrap(e.do("PUT", "/api/reports/"+id, fmt.Sprintf(`{"baseRev":%d,"caseId":%q,"data":%s}`, base, caseID, data), nil))
}

type rec struct {
	Code int
	Body string
	J    map[string]any
}

func wrap(w interface {
	Result() *http.Response
}) *rec {
	r := w.(interface{ Result() *http.Response }).Result()
	var buf bytes.Buffer
	buf.ReadFrom(r.Body)
	out := &rec{Code: r.StatusCode, Body: buf.String()}
	json.Unmarshal(buf.Bytes(), &out.J)
	return out
}

func mkCase(t *testing.T, e *tenv) string {
	t.Helper()
	id := uid()
	if r := wrap(e.do("PUT", "/api/cases/"+id, `{"alias":"Caso A","expediente":"1-2026"}`, nil)); r.Code != 200 {
		t.Fatalf("caso: %d %s", r.Code, r.Body)
	}
	return id
}

func TestMigrationsRepeatable(t *testing.T) {
	e := setup(t, nil)
	if err := migrate(e.db); err != nil {
		t.Fatal(err)
	}
	var n int
	e.db.QueryRow(`SELECT count(*) FROM schema_migrations`).Scan(&n)
	if n != 1 {
		t.Fatalf("migraciones registradas: %d", n)
	}
}

func TestReportLifecycleAndRules(t *testing.T) {
	e := setup(t, nil)
	e.login(t)
	cid, id := mkCase(t, e), uid()
	if r := put(e, id, cid, 0, rj(id, cid, "borrador", nil)); r.Code != 400 {
		t.Fatalf("un informe nuevo debe empezar en dictado: %d", r.Code)
	}
	r := put(e, id, cid, 0, rj(id, cid, "dictado", nil))
	if r.Code != 200 || r.J["rev"].(float64) != 1 {
		t.Fatalf("crear: %d %s", r.Code, r.Body)
	}
	if r := put(e, id, cid, 0, rj(id, cid, "dictado", nil)); r.Code != 200 || r.J["rev"].(float64) != 1 {
		t.Fatalf("reintentar la creación no debe duplicar: %s", r.Body)
	}
	var n int
	e.db.QueryRow(`SELECT count(*) FROM reports`).Scan(&n)
	if n != 1 {
		t.Fatalf("informes: %d", n)
	}
	// transiciones
	if r := put(e, id, cid, 1, rj(id, cid, "revisado", nil)); r.Code != 422 || r.J["code"] != "estado" {
		t.Fatalf("dictado→revisado: %s", r.Body)
	}
	if r := put(e, id, cid, 1, rj(id, cid, "borrador", func(m map[string]any) { m["number"] = "" })); r.Code != 200 || r.J["rev"].(float64) != 2 {
		t.Fatalf("dictado→borrador: %s", r.Body)
	}
	pend := func(m map[string]any) {
		m["sections"] = []any{map[string]any{"id": "conclusiones", "text": "[Por confirmar]", "fields": map[string]string{}, "rows": []any{}, "sources": []any{}}}
		m["pending"] = []any{map[string]any{"text": "Dato dudoso", "done": false}}
	}
	r = put(e, id, cid, 2, rj(id, cid, "revisado", pend))
	if r.Code != 422 || r.J["code"] != "pendientes" || len(r.J["pending"].([]any)) != 3 {
		t.Fatalf("la revisión debe bloquearse en el servidor: %s", r.Body)
	}
	ok := func(m map[string]any) {
		m["number"] = "7-2026"
		m["sections"] = []any{map[string]any{"id": "conclusiones", "text": "listo", "fields": map[string]string{}, "rows": []any{}, "sources": []any{}}}
	}
	if r := put(e, id, cid, 2, rj(id, cid, "revisado", ok)); r.Code != 200 || r.J["rev"].(float64) != 3 {
		t.Fatalf("revisar: %s", r.Body)
	}
	if r := put(e, id, cid, 3, rj(id, cid, "revisado", func(m map[string]any) { ok(m); m["number"] = "8-2026" })); r.Code != 422 || r.J["code"] != "reabrir" {
		t.Fatalf("editar un informe revisado sin reabrirlo: %s", r.Body)
	}
	if r := put(e, id, cid, 3, rj(id, cid, "borrador", func(m map[string]any) { ok(m); m["number"] = "8-2026" })); r.Code != 200 {
		t.Fatalf("reabrir: %s", r.Body)
	}
	// no se cambia plantilla ni caso
	if r := put(e, id, cid, 4, rj(id, cid, "borrador", func(m map[string]any) { m["templateId"] = "adopcion-evaluacion" })); r.Code != 400 {
		t.Fatalf("cambiar plantilla: %d", r.Code)
	}
	if r := put(e, id, cid, 4, rj(id, cid, "borrador", func(m map[string]any) { m["templateVersion"] = "9.9" })); r.Code != 400 {
		t.Fatalf("versión inexistente: %d", r.Code)
	}
	if r := put(e, id, cid, 4, rj(id, cid, "borrador", func(m map[string]any) { m["sections"] = []any{map[string]any{"id": "inventada", "text": "x"}} })); r.Code != 400 {
		t.Fatalf("sección inventada: %d", r.Code)
	}
	// historial de versiones
	v := wrap(e.do("GET", "/api/reports/"+id+"/versions", "", nil))
	if !strings.Contains(v.Body, `"rev":4`) || !strings.Contains(v.Body, `"rev":1`) {
		t.Fatalf("versiones: %s", v.Body)
	}
	// ciclo largo: solo se conservan las últimas 30
	cur := 4
	for i := 0; i < 35; i++ {
		x := i
		if r := put(e, id, cid, cur, rj(id, cid, "borrador", func(m map[string]any) { m["number"] = fmt.Sprint("n", x) })); r.Code != 200 {
			t.Fatalf("iteración %d: %s", i, r.Body)
		} else {
			cur = int(r.J["rev"].(float64))
		}
	}
	e.db.QueryRow(`SELECT count(*) FROM report_versions WHERE report_id = $1`, id).Scan(&n)
	if n != keepVersions {
		t.Fatalf("versiones conservadas: %d", n)
	}
}

func TestOptimisticConcurrency(t *testing.T) {
	e := setup(t, nil)
	e.login(t)
	cid, id := mkCase(t, e), uid()
	put(e, id, cid, 0, rj(id, cid, "dictado", nil))
	a := put(e, id, cid, 1, rj(id, cid, "dictado", func(m map[string]any) { m["number"] = "A" }))
	b := put(e, id, cid, 1, rj(id, cid, "dictado", func(m map[string]any) { m["number"] = "B" }))
	if a.Code != 200 || b.Code != 409 || b.J["code"] != "conflicto" {
		t.Fatalf("el segundo guardado con revisión vieja debe chocar: %d %d", a.Code, b.Code)
	}
	cur := b.J["current"].(map[string]any)
	if cur["rev"].(float64) != 2 || !strings.Contains(fmt.Sprint(cur["data"]), "A") {
		t.Fatalf("el conflicto devuelve la versión vigente: %v", cur)
	}
	if r := put(e, id, cid, 1, rj(id, cid, "dictado", func(m map[string]any) { m["number"] = "A"; m["updatedAt"] = 99 })); r.Code != 200 || r.J["rev"].(float64) != 2 {
		t.Fatalf("el reintento idéntico no crea otra versión: %s", r.Body)
	}
	// carrera real: 12 guardados simultáneos sobre la misma revisión → solo uno gana
	var wg sync.WaitGroup
	codes := make([]int, 12)
	for i := range codes {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			codes[i] = put(e, id, cid, 2, rj(id, cid, "dictado", func(m map[string]any) { m["number"] = fmt.Sprint("c", i) })).Code
		}(i)
	}
	wg.Wait()
	wins, conflicts := 0, 0
	for _, c := range codes {
		if c == 200 {
			wins++
		}
		if c == 409 {
			conflicts++
		}
	}
	if wins != 1 || conflicts != 11 {
		t.Fatalf("carrera: %v", codes)
	}
	var rev, n int
	e.db.QueryRow(`SELECT rev FROM reports WHERE id = $1`, id).Scan(&rev)
	e.db.QueryRow(`SELECT count(*) FROM report_versions WHERE report_id = $1`, id).Scan(&n)
	if rev != 3 || n != 3 {
		t.Fatalf("rev=%d versiones=%d", rev, n)
	}
}

func TestIsolationBetweenUsers(t *testing.T) {
	a := setup(t, nil)
	a.login(t)
	b := a.as(t, "bea@x.pe")
	cid, id := mkCase(t, a), uid()
	put(a, id, cid, 0, rj(id, cid, "dictado", nil))
	aid := uid()
	up := a.upload2(id, aid, png)
	if up.Code != 200 {
		t.Fatalf("anexo: %s", up.Body)
	}
	if r := put(a, id, cid, 1, rj(id, cid, "dictado", func(m map[string]any) { m["annexes"] = []any{map[string]any{"id": aid}} })); r.Code != 200 {
		t.Fatalf("referenciar anexo: %s", r.Body)
	}
	checks := map[string]*rec{
		"leer informe":       wrap(b.do("GET", "/api/reports/"+id, "", nil)),
		"versiones":          wrap(b.do("GET", "/api/reports/"+id+"/versions", "", nil)),
		"borrar informe":     wrap(b.do("DELETE", "/api/reports/"+id, "", nil)),
		"descargar anexo":    wrap(b.do("GET", "/api/reports/"+id+"/annexes/"+aid, "", nil)),
		"borrar anexo":       wrap(b.do("DELETE", "/api/reports/"+id+"/annexes/"+aid, "", nil)),
		"modificar informe":  put(b, id, cid, 1, rj(id, cid, "dictado", func(m map[string]any) { m["number"] = "hack" })),
		"tomar caso ajeno":   wrap(b.do("PUT", "/api/cases/"+cid, `{"alias":"mío","expediente":"x"}`, nil)),
		"subir anexo ajeno":  b.upload2(id, uid(), png),
		"informe en su caso": put(b, uid(), cid, 0, rj(id, cid, "dictado", nil)),
	}
	for name, r := range checks {
		if r.Code != 404 && r.Code != 400 {
			t.Errorf("%s: se esperaba 404/400 y fue %d %s", name, r.Code, r.Body)
		}
		if strings.Contains(r.Body, "Ana") || strings.Contains(r.Body, "Caso A") {
			t.Errorf("%s filtra datos ajenos: %s", name, r.Body)
		}
	}
	if l := wrap(b.do("GET", "/api/reports", "", nil)); l.Body != "[]\n" {
		t.Fatalf("la lista de otra usuaria debe estar vacía: %s", l.Body)
	}
	if l := wrap(b.do("GET", "/api/cases", "", nil)); l.Body != "[]\n" {
		t.Fatalf("casos ajenos visibles: %s", l.Body)
	}
	// nada cambió para la dueña
	var num string
	var n int
	a.db.QueryRow(`SELECT data->>'number' FROM reports WHERE id = $1`, id).Scan(&num)
	a.db.QueryRow(`SELECT count(*) FROM annexes`).Scan(&n)
	if num != "" || n != 1 {
		t.Fatalf("la dueña perdió datos: number=%q anexos=%d", num, n)
	}
	// sin sesión ni encabezado csrf
	a.cookie = nil
	if r := wrap(a.do("GET", "/api/reports/"+id, "", nil)); r.Code != 401 {
		t.Fatalf("sin sesión: %d", r.Code)
	}
}

var png = append([]byte{0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A}, bytes.Repeat([]byte{7}, 64)...)

func (e *tenv) upload2(rid, aid string, data []byte) *rec {
	body, ct := multipartAudio("file", data)
	return wrap(e.do("PUT", "/api/reports/"+rid+"/annexes/"+aid, body, map[string]string{"Content-Type": ct}))
}

func TestAnnexes(t *testing.T) {
	e := setup(t, nil)
	e.login(t)
	cid, id := mkCase(t, e), uid()
	put(e, id, cid, 0, rj(id, cid, "dictado", nil))
	a1 := uid()
	if r := e.upload2(id, a1, png); r.Code != 200 || r.J["contentType"] != "image/png" {
		t.Fatalf("subir: %s", r.Body)
	}
	if r := e.upload2(id, a1, png); r.Code != 200 {
		t.Fatalf("reintento idempotente: %s", r.Body)
	}
	var n int
	e.db.QueryRow(`SELECT count(*) FROM annexes`).Scan(&n)
	if n != 1 {
		t.Fatalf("el reintento no debe duplicar: %d", n)
	}
	if r := e.upload2(id, uid(), []byte("MZ ejecutable disfrazado")); r.Code != 415 {
		t.Fatalf("formato: %d", r.Code)
	}
	if r := e.upload2(id, uid(), append(append([]byte{}, png...), bytes.Repeat([]byte{1}, 5<<20)...)); r.Code != 413 {
		t.Fatalf("tamaño: %d", r.Code)
	}
	if r := e.upload2(uid(), uid(), png); r.Code != 404 {
		t.Fatalf("informe inexistente: %d", r.Code)
	}
	if r := put(e, id, cid, 1, rj(id, cid, "dictado", func(m map[string]any) { m["annexes"] = []any{map[string]any{"id": uid()}} })); r.Code != 422 || r.J["code"] != "anexo" {
		t.Fatalf("anexo no subido: %s", r.Body)
	}
	w := e.do("GET", "/api/reports/"+id+"/annexes/"+a1, "", nil)
	if w.Code != 200 || w.Header().Get("Content-Type") != "image/png" || w.Header().Get("X-Content-Type-Options") != "nosniff" || !strings.Contains(w.Header().Get("Cache-Control"), "no-store") || !bytes.Equal(w.Body.Bytes(), png) {
		t.Fatalf("descarga: %d %v", w.Code, w.Header())
	}
	for i := 0; i < maxAnnexes; i++ {
		if r := e.upload2(id, uid(), png); r.Code != 200 {
			if i != maxAnnexes-1 {
				t.Fatalf("anexo %d: %s", i, r.Body)
			}
		}
	}
	e.db.QueryRow(`SELECT count(*) FROM annexes`).Scan(&n)
	if n != maxAnnexes {
		t.Fatalf("límite de anexos: %d", n)
	}
	if r := wrap(e.do("DELETE", "/api/reports/"+id+"/annexes/"+a1, "", nil)); r.Code != 204 {
		t.Fatalf("borrar anexo: %d", r.Code)
	}
	if r := wrap(e.do("DELETE", "/api/reports/"+id, "", nil)); r.Code != 204 {
		t.Fatalf("borrar informe: %d", r.Code)
	}
	for _, tb := range []string{"annexes", "report_versions", "reports"} {
		e.db.QueryRow(`SELECT count(*) FROM ` + tb).Scan(&n)
		if n != 0 {
			t.Fatalf("al borrar el informe debe borrarse %s (%d)", tb, n)
		}
	}
}

func TestRetentionPurge(t *testing.T) {
	e := setup(t, nil)
	e.login(t)
	c1, c2 := mkCase(t, e), mkCase(t, e)
	old, fresh := uid(), uid()
	put(e, old, c1, 0, rj(old, c1, "dictado", nil))
	put(e, fresh, c2, 0, rj(fresh, c2, "dictado", nil))
	e.upload2(old, uid(), png)
	e.db.Exec(`UPDATE reports SET updated_at = now() - interval '100 days' WHERE id = $1`, old)
	e.db.Exec(`UPDATE cases SET updated_at = now() - interval '100 days' WHERE id = $1`, c1)
	if n, _ := purge(nil2(), e.db, 0); n != 0 {
		t.Fatal("con 0 días no se borra nada")
	}
	n, err := purge(nil2(), e.db, 30)
	if err != nil || n != 1 {
		t.Fatalf("purga: %d %v", n, err)
	}
	var r, c, a int
	e.db.QueryRow(`SELECT count(*) FROM reports`).Scan(&r)
	e.db.QueryRow(`SELECT count(*) FROM cases`).Scan(&c)
	e.db.QueryRow(`SELECT count(*) FROM annexes`).Scan(&a)
	if r != 1 || c != 1 || a != 0 {
		t.Fatalf("informes=%d casos=%d anexos=%d", r, c, a)
	}
}

func TestCaseValidation(t *testing.T) {
	e := setup(t, nil)
	e.login(t)
	for name, body := range map[string]string{"sin alias": `{"alias":"","expediente":"1"}`, "sin expediente": `{"alias":"a","expediente":" "}`, "roto": `{`} {
		if r := wrap(e.do("PUT", "/api/cases/"+uid(), body, nil)); r.Code != 400 {
			t.Errorf("%s: %d", name, r.Code)
		}
	}
	if r := wrap(e.do("PUT", "/api/cases/no-es-uuid", `{"alias":"a","expediente":"1"}`, nil)); r.Code != 400 {
		t.Fatalf("id inválido: %d", r.Code)
	}
	if r := wrap(e.do("GET", "/api/reports/%27%3B%20DROP%20TABLE%20reports%3B--", "", nil)); r.Code != 400 && r.Code != 404 {
		t.Fatalf("inyección en la ruta: %d", r.Code)
	}
	var n int
	if err := e.db.QueryRow(`SELECT count(*) FROM reports`).Scan(&n); err != nil {
		t.Fatal(err)
	}
}

func TestUnresolvedRule(t *testing.T) {
	cat, _ := loadCatalog()
	tp := cat.byID["seguimiento-caso"]
	d := &rData{Number: "1", Mode: "acompanada"}
	d.Me.Name = "Ana"
	d.Team = append(d.Team, struct {
		Status string `json:"status"`
	}{"pendiente"})
	if l := unresolved(d, tp); len(l) != 1 || !strings.Contains(l[0], "aportes") {
		t.Fatalf("%v", l)
	}
	d.Mode = "sola"
	d.Me.Name = ""
	if l := unresolved(d, tp); len(l) != 1 || !strings.Contains(l[0], "firma") {
		t.Fatalf("%v", l)
	}
}

var _ = time.Second

func nil2() context.Context { return context.Background() }

func TestOpenAccessWithoutLoginOrCookies(t *testing.T) {
	e := setup(t, func(c *Config) { c.OpenAccess = true; c.Users = nil; c.SessionSecret = nil })
	// sin iniciar sesión se entra directo
	w := e.do("GET", "/api/me", "", nil)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"open":true`) {
		t.Fatalf("me: %d %s", w.Code, w.Body)
	}
	cid, id := mkCase(t, e), uid()
	if r := put(e, id, cid, 0, rj(id, cid, "dictado", nil)); r.Code != 200 {
		t.Fatalf("guardar sin login: %s", r.Body)
	}
	if l := wrap(e.do("GET", "/api/reports", "", nil)); !strings.Contains(l.Body, id) {
		t.Fatalf("lista: %s", l.Body)
	}
	if w := e.do("GET", "/api/templates", "", nil); w.Code != 200 {
		t.Fatalf("plantillas: %d", w.Code)
	}
	if w := e.do("POST", "/api/draft", draftBody("seguimiento-caso", ""), nil); w.Code != 200 {
		t.Fatalf("redactar: %d", w.Code)
	}
	// nunca se emite una cookie
	for _, p := range []string{"/api/me", "/api/reports", "/api/templates"} {
		if c := e.do("GET", p, "", nil).Result().Cookies(); len(c) != 0 {
			t.Fatalf("%s emitió cookies: %v", p, c)
		}
	}
	if w := e.do("POST", "/api/login", `{"email":"a@x.pe","password":"x"}`, nil); w.Code != 404 || len(w.Result().Cookies()) != 0 {
		t.Fatalf("el login no existe en este modo: %d", w.Code)
	}
	// lo demás de la seguridad se mantiene: origen permitido y encabezado propio
	if w := e.do("GET", "/api/reports", "", map[string]string{"Origin": "https://malo.test"}); w.Code != 403 {
		t.Fatalf("origen malo: %d", w.Code)
	}
	if w := e.do("PUT", "/api/cases/"+uid(), `{"alias":"a","expediente":"1"}`, map[string]string{"X-Dictamia": ""}); w.Code != 403 {
		t.Fatalf("sin encabezado: %d", w.Code)
	}
	// una identidad enviada por el cliente no cambia el espacio de trabajo
	if w := e.do("GET", "/api/me", "", map[string]string{"X-User": "otra@x.pe"}); !strings.Contains(w.Body.String(), openUser) {
		t.Fatal("X-User del cliente no debe valer")
	}
}

func TestConfigOpenAccessNeedsNoSecrets(t *testing.T) {
	for _, k := range []string{"OPENAI_API_KEY", "SESSION_SECRET", "AUTH_USERS", "ALLOWED_ORIGINS", "DEMO_MODE", "DATABASE_URL"} {
		t.Setenv(k, "")
	}
	t.Setenv("OPEN_ACCESS", "true")
	t.Setenv("OPENAI_API_KEY", "k")
	t.Setenv("DATABASE_URL", "postgres://u:p@h/db")
	t.Setenv("ALLOWED_ORIGINS", "https://app.test")
	if c, err := loadConfig(); err != nil || !c.OpenAccess {
		t.Fatalf("modo abierto sin SESSION_SECRET ni AUTH_USERS: %v", err)
	}
	t.Setenv("OPEN_ACCESS", "false")
	if _, err := loadConfig(); err == nil || !strings.Contains(err.Error(), "AUTH_USERS") {
		t.Fatalf("con login siguen siendo obligatorios: %v", err)
	}
}
