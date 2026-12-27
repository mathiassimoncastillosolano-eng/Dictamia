import json, re, http.server
from email import message_from_bytes
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def do_POST(self):
        n=int(self.headers.get('Content-Length',0)); body=self.rfile.read(n)
        if self.headers.get('Authorization')!='Bearer sk-test': self.send_response(401); self.end_headers(); return
        if self.path.endswith('/audio/transcriptions'):
            out={"text":"Hoy visité el domicilio de la familia y conversé con la madre sobre el régimen de visitas."}
        else:
            req=json.loads(body); user=req['messages'][1]['content']
            if 'preguntas breves' in user: content={"questions":["¿En qué fecha se realizó la visita?","¿Quiénes estuvieron presentes?"]}
            else:
                secs=[]
                for line in re.findall(r'(?m)^- id=([a-z0-9-]+) \|.*$',user):
                    pass
                for m in re.finditer(r'(?m)^- id=([a-z0-9-]+) \|(.*)$',user):
                    sid,rest=m.group(1),m.group(2); fields=[]; rows=[]
                    c=re.search(r'CAMPOS \(key=etiqueta\): (.*)$',rest)
                    if c: fields=[{"key":kv.split('=')[0],"value":"Dato "+kv.split('=')[0]} for kv in c.group(1).split('; ')]
                    t=re.search(r'TABLA con columnas: (\[.*\])',rest)
                    if t: rows=[{"cells":["Fila "+x for x in json.loads(t.group(1))]}]
                    secs.append({"id":sid,"text":"Texto redactado para "+sid+".","fields":fields,"rows":rows,"sources":["relato"]})
                content={"pending":["Confirmar la hora de la visita"],"sections":secs}
            out={"choices":[{"message":{"content":json.dumps(content,ensure_ascii=False)}}]}
        b=json.dumps(out,ensure_ascii=False).encode(); self.send_response(200); self.send_header('Content-Type','application/json'); self.end_headers(); self.wfile.write(b)
http.server.ThreadingHTTPServer(('127.0.0.1',8098),H).serve_forever()
