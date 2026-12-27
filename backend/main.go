package main

import (
	"context"
	"database/sql"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

func newServer(c Config, cat *Catalog, db *sql.DB) (*server, http.Handler) {
	s := &server{cfg: c, cat: cat, ai: newOpenAI(c), db: db, loginRL: newLimiter(5)}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { writeJSON(w, 200, map[string]bool{"ok": true}) })
	mux.Handle("POST /api/login", csrf(http.HandlerFunc(s.login)))
	mux.Handle("POST /api/logout", csrf(http.HandlerFunc(s.logout)))

	private := http.NewServeMux()
	private.HandleFunc("GET /api/me", s.me)
	private.HandleFunc("GET /api/templates", s.templates)
	private.HandleFunc("GET /api/templates/{id}", s.template)
	private.HandleFunc("GET /api/templates/{id}/word", s.word)
	private.HandleFunc("POST /api/questions", s.questions)
	private.HandleFunc("POST /api/draft", s.draft)
	private.HandleFunc("POST /api/transcribe", s.transcribe)

	data := http.NewServeMux() // el guardado automático necesita más margen que la IA
	data.HandleFunc("GET /api/cases", s.listCases)
	data.HandleFunc("PUT /api/cases/{id}", s.putCase)
	data.HandleFunc("GET /api/reports", s.listReports)
	data.HandleFunc("GET /api/reports/{id}", s.getReport)
	data.HandleFunc("PUT /api/reports/{id}", s.putReport)
	data.HandleFunc("DELETE /api/reports/{id}", s.deleteReport)
	data.HandleFunc("GET /api/reports/{id}/versions", s.versions)
	data.HandleFunc("PUT /api/reports/{id}/annexes/{aid}", s.putAnnex)
	data.HandleFunc("GET /api/reports/{id}/annexes/{aid}", s.getAnnex)
	data.HandleFunc("DELETE /api/reports/{id}/annexes/{aid}", s.deleteAnnex)

	dataRL := rateLimit(newLimiter(c.RatePerMin*10), newLimiter(c.RatePerMin*50), csrf(s.session(data)))
	aiRL := rateLimit(newLimiter(c.RatePerMin), newLimiter(c.RatePerMin*5), csrf(s.session(private)))
	mux.Handle("/api/cases", dataRL)
	mux.Handle("/api/cases/", dataRL)
	mux.Handle("/api/reports", dataRL)
	mux.Handle("/api/reports/", dataRL)
	mux.Handle("/api/", aiRL)
	return s, logging(cors(c.Origins, mux))
}

func main() {
	if len(os.Args) > 1 && os.Args[1] == "smoke" {
		os.Exit(runSmoke())
	}
	c, err := loadConfig()
	if err != nil {
		log.Fatal(err)
	}
	cat, err := loadCatalog()
	if err != nil {
		log.Fatal(err)
	}
	db, err := openDB(c.DatabaseURL)
	if err != nil {
		log.Fatalf("no se pudo conectar a la base de datos: %v", err)
	}
	if err := migrate(db); err != nil {
		log.Fatal(err)
	}
	if c.RetentionDays > 0 {
		go func() {
			for {
				if n, err := purge(context.Background(), db, c.RetentionDays); err != nil {
					log.Printf("purga: %v", err)
				} else if n > 0 {
					log.Printf("purga: %d informes eliminados por antigüedad", n)
				}
				time.Sleep(24 * time.Hour)
			}
		}()
	}
	_, h := newServer(c, cat, db)
	srv := &http.Server{Addr: ":" + c.Port, Handler: h, ReadHeaderTimeout: 10 * time.Second, ReadTimeout: 60 * time.Second, WriteTimeout: 100 * time.Second, IdleTimeout: 60 * time.Second}
	go func() {
		log.Printf("escuchando en :%s (modelo %s, demostración=%t)", c.Port, c.Model, c.Demo)
		if err := srv.ListenAndServe(); err != http.ErrServerClosed {
			log.Fatal(err)
		}
	}()
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	srv.Shutdown(ctx)
}
