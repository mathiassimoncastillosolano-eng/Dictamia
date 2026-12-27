package main

import (
	"encoding/json"
	"log"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"dictamia/authx"
)

const cookieName = "dictamia_session"

// openUser es la identidad única con que se guardan los datos cuando no hay login (OPEN_ACCESS=true).
const openUser = "acceso-directo"

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

func fail(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]string{"error": msg, "code": code})
}

func cors(origins []string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		w.Header().Add("Vary", "Origin")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if origin != "" {
			ok := false
			for _, o := range origins {
				ok = ok || o == origin
			}
			if !ok {
				fail(w, http.StatusForbidden, "origen", "origen no permitido")
				return
			}
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Credentials", "true")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-Dictamia")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
			w.Header().Set("Access-Control-Max-Age", "600")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// csrf exige un encabezado propio en toda operación que cambia datos; el navegador solo lo envía tras un preflight aprobado.
func csrf(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Header.Get("X-Dictamia") != "1" {
			fail(w, http.StatusForbidden, "csrf", "solicitud no válida")
			return
		}
		next.ServeHTTP(w, r)
	})
}

type ctxKey struct{}

func (s *server) session(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if s.cfg.OpenAccess { // sin login ni cookies: todo el que llegue usa el mismo espacio de trabajo
			r.Header.Set("X-User", openUser)
			next.ServeHTTP(w, r)
			return
		}
		c, err := r.Cookie(cookieName)
		if err != nil {
			fail(w, http.StatusUnauthorized, "sesion", "inicia sesión")
			return
		}
		email, ok := authx.Check(s.cfg.SessionSecret, c.Value, time.Now())
		if !ok {
			fail(w, http.StatusUnauthorized, "sesion", "tu sesión venció")
			return
		}
		r.Header.Set("X-User", email)
		next.ServeHTTP(w, r)
	})
}

type window struct {
	start time.Time
	n     int
}

type limiter struct {
	mu     sync.Mutex
	perMin int
	byKey  map[string]*window
}

func newLimiter(n int) *limiter { return &limiter{perMin: n, byKey: map[string]*window{}} }

func (l *limiter) allow(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if len(l.byKey) > 10000 {
		for k, w := range l.byKey {
			if now.Sub(w.start) > time.Minute {
				delete(l.byKey, k)
			}
		}
	}
	w := l.byKey[key]
	if w == nil || now.Sub(w.start) > time.Minute {
		w = &window{start: now}
		l.byKey[key] = w
	}
	w.n++
	return w.n <= l.perMin
}

func clientIP(r *http.Request) string {
	if x := r.Header.Get("X-Forwarded-For"); x != "" {
		return strings.TrimSpace(strings.Split(x, ",")[0])
	}
	h, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return h
}

func rateLimit(perIP, global *limiter, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !perIP.allow(clientIP(r)) || !global.allow("all") {
			w.Header().Set("Retry-After", "60")
			fail(w, http.StatusTooManyRequests, "limite", "demasiadas solicitudes, espera un minuto")
			return
		}
		next.ServeHTTP(w, r)
	})
}

type statusWriter struct {
	http.ResponseWriter
	code int
}

func (s *statusWriter) WriteHeader(c int) { s.code = c; s.ResponseWriter.WriteHeader(c) }

// logging nunca registra cuerpos, correos ni contenido de casos.
func logging(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		sw := &statusWriter{ResponseWriter: w, code: 200}
		defer func() {
			if e := recover(); e != nil {
				log.Printf("panic: %v", e)
				fail(sw, http.StatusInternalServerError, "interno", "error interno")
			}
			log.Printf("%s %s %d %s", r.Method, r.URL.Path, sw.code, time.Since(start).Round(time.Millisecond))
		}()
		next.ServeHTTP(sw, r)
	})
}
