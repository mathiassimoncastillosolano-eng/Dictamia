package main

import (
	"fmt"
	"os"
	"strconv"
	"strings"

	"dictamia/authx"
)

type Config struct {
	Port            string
	APIKey          string
	Model           string
	TranscribeModel string
	BaseURL         string
	SessionSecret   []byte
	Users           map[string]string
	Origins         []string
	RatePerMin      int
	CookieSecure    bool
	Demo            bool
	DatabaseURL     string
	OpenAccess      bool
	RetentionDays   int
}

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func loadConfig() (Config, error) {
	c := Config{
		Port:            env("PORT", "8080"),
		APIKey:          os.Getenv("OPENAI_API_KEY"),
		Model:           env("OPENAI_MODEL", "gpt-4o-mini"),
		TranscribeModel: env("OPENAI_TRANSCRIBE_MODEL", "gpt-4o-transcribe"),
		BaseURL:         strings.TrimRight(env("OPENAI_BASE_URL", "https://api.openai.com/v1"), "/"),
		SessionSecret:   []byte(os.Getenv("SESSION_SECRET")),
		RatePerMin:      20,
		CookieSecure:    env("COOKIE_SECURE", "true") != "false",
		Demo:            os.Getenv("DEMO_MODE") == "true",
		DatabaseURL:     os.Getenv("DATABASE_URL"),
		OpenAccess:      os.Getenv("OPEN_ACCESS") == "true",
	}
	for _, o := range strings.Split(os.Getenv("ALLOWED_ORIGINS"), ",") {
		if o = strings.TrimRight(strings.TrimSpace(o), "/"); o != "" {
			c.Origins = append(c.Origins, o)
		}
	}
	if v := os.Getenv("RATE_LIMIT_PER_MIN"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 {
			return c, fmt.Errorf("RATE_LIMIT_PER_MIN debe ser un número mayor a 0")
		}
		c.RatePerMin = n
	}
	if v := os.Getenv("RETENTION_DAYS"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 0 {
			return c, fmt.Errorf("RETENTION_DAYS debe ser un número de días (0 = no borrar automáticamente)")
		}
		c.RetentionDays = n
	}
	users, err := authx.ParseUsers(os.Getenv("AUTH_USERS"))
	if err != nil {
		return c, err
	}
	c.Users = users
	var missing []string
	if c.APIKey == "" && !c.Demo {
		missing = append(missing, "OPENAI_API_KEY (o DEMO_MODE=true)")
	}
	if !c.OpenAccess && len(c.SessionSecret) < 32 {
		missing = append(missing, "SESSION_SECRET (mínimo 32 caracteres)")
	}
	if !c.OpenAccess && len(c.Users) == 0 {
		missing = append(missing, "AUTH_USERS (o OPEN_ACCESS=true para entrar sin login)")
	}
	if c.DatabaseURL == "" {
		missing = append(missing, "DATABASE_URL")
	}
	if len(c.Origins) == 0 {
		missing = append(missing, "ALLOWED_ORIGINS")
	}
	if len(missing) > 0 {
		return c, fmt.Errorf("faltan variables de entorno: %s", strings.Join(missing, ", "))
	}
	return c, nil
}
