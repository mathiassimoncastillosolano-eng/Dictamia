// Package authx: contraseñas con PBKDF2-HMAC-SHA256 y sesiones firmadas, solo con la biblioteca estándar.
package authx

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

const Iterations = 310000

var b64 = base64.RawStdEncoding

func pbkdf2(password, salt []byte, iter, keyLen int) []byte {
	prf := hmac.New(sha256.New, password)
	var out []byte
	for block := 1; len(out) < keyLen; block++ {
		prf.Reset()
		prf.Write(salt)
		var idx [4]byte
		binary.BigEndian.PutUint32(idx[:], uint32(block))
		prf.Write(idx[:])
		u := prf.Sum(nil)
		t := append([]byte(nil), u...)
		for i := 1; i < iter; i++ {
			prf.Reset()
			prf.Write(u)
			u = prf.Sum(u[:0])
			for j := range t {
				t[j] ^= u[j]
			}
		}
		out = append(out, t...)
	}
	return out[:keyLen]
}

// Hash devuelve "pbkdf2-sha256$iteraciones$sal$hash".
func Hash(password string) (string, error) {
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	return fmt.Sprintf("pbkdf2-sha256$%d$%s$%s", Iterations, b64.EncodeToString(salt), b64.EncodeToString(pbkdf2([]byte(password), salt, Iterations, 32))), nil
}

func Verify(password, stored string) bool {
	p := strings.Split(stored, "$")
	if len(p) != 4 || p[0] != "pbkdf2-sha256" {
		return false
	}
	iter, err := strconv.Atoi(p[1])
	if err != nil || iter < 1 || iter > 5_000_000 {
		return false
	}
	salt, e1 := b64.DecodeString(p[2])
	want, e2 := b64.DecodeString(p[3])
	if e1 != nil || e2 != nil || len(want) == 0 {
		return false
	}
	return subtle.ConstantTimeCompare(pbkdf2([]byte(password), salt, iter, len(want)), want) == 1
}

// ParseUsers lee "correo:hash;correo2:hash2".
func ParseUsers(s string) (map[string]string, error) {
	users := map[string]string{}
	for _, e := range strings.Split(s, ";") {
		e = strings.TrimSpace(e)
		if e == "" {
			continue
		}
		email, hash, ok := strings.Cut(e, ":")
		email = strings.ToLower(strings.TrimSpace(email))
		if !ok || email == "" || !strings.HasPrefix(hash, "pbkdf2-sha256$") {
			return nil, errors.New("AUTH_USERS tiene un formato inválido (usa correo:hash;correo:hash)")
		}
		users[email] = hash
	}
	return users, nil
}

type claims struct {
	Email string `json:"e"`
	Exp   int64  `json:"x"`
}

func Sign(secret []byte, email string, ttl time.Duration, now time.Time) string {
	payload, _ := json.Marshal(claims{Email: email, Exp: now.Add(ttl).Unix()})
	body := base64.RawURLEncoding.EncodeToString(payload)
	return body + "." + mac(secret, body)
}

func mac(secret []byte, body string) string {
	h := hmac.New(sha256.New, secret)
	h.Write([]byte(body))
	return base64.RawURLEncoding.EncodeToString(h.Sum(nil))
}

// Check devuelve el correo si la firma es válida y no venció.
func Check(secret []byte, token string, now time.Time) (string, bool) {
	body, sig, ok := strings.Cut(token, ".")
	if !ok || subtle.ConstantTimeCompare([]byte(sig), []byte(mac(secret, body))) != 1 {
		return "", false
	}
	raw, err := base64.RawURLEncoding.DecodeString(body)
	var c claims
	if err != nil || json.Unmarshal(raw, &c) != nil || c.Email == "" || now.Unix() >= c.Exp {
		return "", false
	}
	return c.Email, true
}
