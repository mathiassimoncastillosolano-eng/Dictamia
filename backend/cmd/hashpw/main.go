// Genera el hash de una contraseña para AUTH_USERS. Uso: go run ./cmd/hashpw  (la clave se lee por entrada estándar)
package main

import (
	"bufio"
	"fmt"
	"os"
	"strings"

	"dictamia/authx"
)

func main() {
	fmt.Fprintln(os.Stderr, "Escribe la contraseña y pulsa Enter:")
	pw, _ := bufio.NewReader(os.Stdin).ReadString('\n')
	pw = strings.TrimRight(pw, "\r\n")
	if len(pw) < 10 {
		fmt.Fprintln(os.Stderr, "Usa al menos 10 caracteres.")
		os.Exit(1)
	}
	h, err := authx.Hash(pw)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	fmt.Println(h)
}
