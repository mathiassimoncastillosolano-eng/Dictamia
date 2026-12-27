package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"time"
)

var errProvider = errors.New("fallo del proveedor")

type OpenAI struct {
	key, model, transcribe, base string
	http                         *http.Client
}

func newOpenAI(c Config) *OpenAI {
	return &OpenAI{key: c.APIKey, model: c.Model, transcribe: c.TranscribeModel, base: c.BaseURL, http: &http.Client{Timeout: 90 * time.Second}}
}

// logProvider registra solo metadatos (estado, tipo y código del error), nunca el cuerpo.
func logProvider(status int, raw []byte) {
	var e struct {
		Error struct {
			Type string `json:"type"`
			Code string `json:"code"`
		} `json:"error"`
	}
	json.Unmarshal(raw, &e)
	log.Printf("openai status=%d type=%q code=%q", status, e.Error.Type, e.Error.Code)
}

func (o *OpenAI) do(req *http.Request) ([]byte, error) {
	req.Header.Set("Authorization", "Bearer "+o.key)
	res, err := o.http.Do(req)
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			return nil, context.DeadlineExceeded
		}
		return nil, errProvider
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(res.Body, 4<<20))
	if res.StatusCode != http.StatusOK {
		logProvider(res.StatusCode, raw)
		return nil, fmt.Errorf("%w: %d", errProvider, res.StatusCode)
	}
	return raw, nil
}

// JSON pide una respuesta con esquema estricto y la decodifica en out.
func (o *OpenAI) JSON(ctx context.Context, system, user, name string, schema map[string]any, out any) error {
	body, _ := json.Marshal(map[string]any{
		"model":           o.model,
		"messages":        []map[string]string{{"role": "system", "content": system}, {"role": "user", "content": user}},
		"response_format": map[string]any{"type": "json_schema", "json_schema": map[string]any{"name": name, "strict": true, "schema": schema}},
	})
	req, _ := http.NewRequestWithContext(ctx, http.MethodPost, o.base+"/chat/completions", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	raw, err := o.do(req)
	if err != nil {
		return err
	}
	var r struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
				Refusal string `json:"refusal"`
			} `json:"message"`
		} `json:"choices"`
	}
	if json.Unmarshal(raw, &r) != nil || len(r.Choices) == 0 || r.Choices[0].Message.Content == "" {
		return errProvider
	}
	return json.Unmarshal([]byte(r.Choices[0].Message.Content), out)
}

// Transcribe envía el audio a la API de transcripción y devuelve el texto.
func (o *OpenAI) Transcribe(ctx context.Context, audio []byte, filename, mime string) (string, error) {
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	w.WriteField("model", o.transcribe)
	w.WriteField("language", "es")
	w.WriteField("response_format", "json")
	h := textproto.MIMEHeader{}
	h.Set("Content-Disposition", fmt.Sprintf(`form-data; name="file"; filename=%q`, filename))
	h.Set("Content-Type", mime)
	part, _ := w.CreatePart(h)
	part.Write(audio)
	w.Close()
	req, _ := http.NewRequestWithContext(ctx, http.MethodPost, o.base+"/audio/transcriptions", &buf)
	req.Header.Set("Content-Type", w.FormDataContentType())
	raw, err := o.do(req)
	if err != nil {
		return "", err
	}
	var r struct {
		Text string `json:"text"`
	}
	if json.Unmarshal(raw, &r) != nil {
		return "", errProvider
	}
	return r.Text, nil
}
