package authx

import (
	"encoding/hex"
	"strings"
	"testing"
	"time"
)

func TestPBKDF2Vectors(t *testing.T) {
	cases := []struct {
		iter int
		want string
	}{
		{1, "120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b"},
		{2, "ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43"},
		{4096, "c5e478d59288c841aa530db6845c4c8d962893a001ce4e11a4963873aa98134a"},
	}
	for _, c := range cases {
		if got := hex.EncodeToString(pbkdf2([]byte("password"), []byte("salt"), c.iter, 32)); got != c.want {
			t.Errorf("iter %d: %s", c.iter, got)
		}
	}
}

func TestHashVerify(t *testing.T) {
	h, err := Hash("clave-secreta")
	if err != nil || !Verify("clave-secreta", h) || Verify("otra", h) || Verify("x", "basura") {
		t.Fatal("hash/verify")
	}
	h2, _ := Hash("clave-secreta")
	if h == h2 {
		t.Fatal("la sal debe variar")
	}
	if _, err := ParseUsers("a@x.pe:" + h + ";B@x.pe:" + h); err != nil {
		t.Fatal(err)
	}
	if _, err := ParseUsers("sin-hash"); err == nil {
		t.Fatal("formato inválido")
	}
}

func TestSession(t *testing.T) {
	sec := []byte(strings.Repeat("k", 32))
	now := time.Now()
	tok := Sign(sec, "a@x.pe", time.Hour, now)
	if e, ok := Check(sec, tok, now); !ok || e != "a@x.pe" {
		t.Fatal("válida")
	}
	if _, ok := Check(sec, tok, now.Add(2*time.Hour)); ok {
		t.Fatal("vencida")
	}
	if _, ok := Check([]byte(strings.Repeat("z", 32)), tok, now); ok {
		t.Fatal("otra clave")
	}
	body, sig, _ := strings.Cut(tok, ".")
	if _, ok := Check(sec, body+"x."+sig, now); ok {
		t.Fatal("alterada")
	}
}
