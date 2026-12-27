package main

import (
	"embed"
	"encoding/json"
	"fmt"
)

//go:embed templates/templates.json templates/docx/*.docx
var tplFS embed.FS

type Table struct {
	Kind      string          `json:"kind"`
	Columns   json.RawMessage `json:"columns"`
	Rows      [][]string      `json:"rows,omitempty"`
	BlankRows int             `json:"blankRows,omitempty"`
	Fields    []Field         `json:"fields,omitempty"`
}

type Field struct {
	Key   string `json:"key"`
	Label string `json:"label"`
}

type Section struct {
	ID        string   `json:"id"`
	Title     string   `json:"title"`
	Level     int      `json:"level"`
	Kind      string   `json:"kind"`
	Hint      string   `json:"hint"`
	Table     *Table   `json:"table"`
	Fields    []string `json:"fields"`
	Attach    bool     `json:"attach"`
	Container bool     `json:"container"`
}

type Template struct {
	ID       string    `json:"id"`
	Version  string    `json:"version"`
	Number   int       `json:"number"`
	Name     string    `json:"name"`
	Title    string    `json:"title"`
	Aliases  []string  `json:"aliases"`
	Notes    []string  `json:"notes"`
	Sections []Section `json:"sections"`
}

type Catalog struct {
	list []Template
	byID map[string]*Template
}

func loadCatalog() (*Catalog, error) {
	raw, err := tplFS.ReadFile("templates/templates.json")
	if err != nil {
		return nil, err
	}
	c := &Catalog{byID: map[string]*Template{}}
	if err := json.Unmarshal(raw, &c.list); err != nil {
		return nil, err
	}
	if len(c.list) != 15 {
		return nil, fmt.Errorf("se esperaban 15 plantillas y hay %d", len(c.list))
	}
	for i := range c.list {
		t := &c.list[i]
		if _, err := tplFS.ReadFile("templates/docx/" + t.ID + ".docx"); err != nil {
			return nil, fmt.Errorf("falta el Word base de %s", t.ID)
		}
		c.byID[t.ID] = t
	}
	return c, nil
}

func (t *Template) section(id string) *Section {
	for i := range t.Sections {
		if t.Sections[i].ID == id {
			return &t.Sections[i]
		}
	}
	return nil
}

// columnCount devuelve cuántas columnas tiene una tabla tipo cuadrícula.
func (tb *Table) columnCount() int {
	var cols []string
	if json.Unmarshal(tb.Columns, &cols) == nil {
		return len(cols)
	}
	return 0
}
