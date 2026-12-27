package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

func newServer(c Config, cat *Catalog) (*server, http.Handler) {
	s := &server{cfg: c, cat: cat, ai: newOpenAI(c), loginRL: newLimiter(5)}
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

	aiRL := rateLimit(newLimiter(c.RatePerMin), newLimiter(c.RatePerMin*5), csrf(s.session(private)))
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
	_, h := newServer(c, cat)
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
