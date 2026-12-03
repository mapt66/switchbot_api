import os
import csv
import io
import psycopg2
from psycopg2.extras import RealDictCursor
from fastapi import FastAPI, UploadFile, File, HTTPException, Header, Query
from pydantic import BaseModel
from typing import Optional
from datetime import datetime

app = FastAPI(title="API Meteorologia - Casa & Terreno")

# URL da base de dados PostgreSQL (configurada nas variáveis de ambiente da Vercel)
DATABASE_URL = os.environ.get("DATABASE_URL")
# Chave secreta simples para impedir que estranhos enviem dados falsos para a tua API
API_KEY = os.environ.get("API_KEY", "minha_chave_secreta_123")

def get_conn():
    return psycopg2.connect(DATABASE_URL, cursor_factory=RealDictCursor)

def iniciar_tabela():
    conn = get_conn()
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS leituras (
            id SERIAL PRIMARY KEY,
            data_hora TIMESTAMP NOT NULL,
            local VARCHAR(20) NOT NULL,
            temperatura REAL NOT NULL,
            humidade INTEGER NOT NULL,
            bateria INTEGER,
            UNIQUE(data_hora, local)
        );
    """)
    conn.commit()
    cur.close()
    conn.close()

class LeituraEntrada(BaseModel):
    local: str = "casa"
    temperatura: float
    humidade: int
    bateria: Optional[int] = None
    data_hora: Optional[str] = None

@app.on_event("startup")
def startup():
    if DATABASE_URL:
        iniciar_tabela()

@app.get("/")
def raiz():
    return {"estado": "online", "endpoints": ["/atual", "/historico", "/resumo", "/registar", "/upload-csv"]}

# 1. Endpoint para a Raspberry Pi 5 enviar leituras em tempo real
@app.post("/registar")
def registar_leitura(dados: LeituraEntrada, x_api_key: str = Header(None)):
    if x_api_key != API_KEY:
        raise HTTPException(status_code=401, detail="Chave API inválida")
    
    ts = dados.data_hora or datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    conn = get_conn()
    cur = conn.cursor()
    cur.execute("""
        INSERT INTO leituras (data_hora, local, temperatura, humidade, bateria)
        VALUES (%s, %s, %s, %s, %s)
        ON CONFLICT (data_hora, local) DO UPDATE 
        SET temperatura = EXCLUDED.temperatura, humidade = EXCLUDED.humidade, bateria = EXCLUDED.bateria;
    """, (ts, dados.local, dados.temperatura, dados.humidade, dados.bateria))
    conn.commit()
    cur.close()
    conn.close()
    return {"status": "ok", "gravado": dados}

# 2. Endpoint para fazer upload direto do ficheiro .csv exportado da app SwitchBot (Terreno)
@app.post("/upload-csv")
async def upload_csv_terreno(
    ficheiro: UploadFile = File(...),
    local: str = Query("terreno"),
    x_api_key: str = Header(None)
):
    if x_api_key != API_KEY:
        raise HTTPException(status_code=401, detail="Chave API inválida")

    conteudo = await ficheiro.read()
    texto = conteudo.decode("utf-8-sig")
    leitor = csv.DictReader(io.StringIO(texto))

    conn = get_conn()
    cur = conn.cursor()
    inseridos = 0

    for linha in leitor:
        # Formato exato do CSV do SwitchBot: Date | Temperature_Celsius(℃) | Relative_Humidity(%)
        data_str = linha.get("Date")
        temp_str = linha.get("Temperature_Celsius(℃)") or linha.get("Temperature_Celsius(C)")
        hum_str = linha.get("Relative_Humidity(%)")

        if data_str and temp_str and hum_str:
            temp = float(temp_str.replace(",", "."))
            hum = int(float(hum_str.replace(",", ".")))
            cur.execute("""
                INSERT INTO leituras (data_hora, local, temperatura, humidade)
                VALUES (%s, %s, %s, %s)
                ON CONFLICT (data_hora, local) DO NOTHING;
            """, (data_str, local, temp, hum))
            inseridos += cur.rowcount

    conn.commit()
    cur.close()
    conn.close()
    return {"status": "ok", "novos_registos_importados": inseridos}

# 3. Consultar última leitura de Casa e do Terreno
@app.get("/atual")
def atual(local: Optional[str] = None):
    conn = get_conn()
    cur = conn.cursor()
    if local:
        cur.execute("SELECT * FROM leituras WHERE local = %s ORDER BY data_hora DESC LIMIT 1", (local,))
        res = cur.fetchone()
    else:
        cur.execute("""
            SELECT DISTINCT ON (local) *
            FROM leituras
            ORDER BY local, data_hora DESC;
        """)
        res = cur.fetchall()
    cur.close()
    conn.close()
    return res

# 4. Histórico de registos
@app.get("/historico")
def historico(local: Optional[str] = None, limite: int = Query(100, ge=1, le=5000)):
    conn = get_conn()
    cur = conn.cursor()
    if local:
        cur.execute("SELECT * FROM leituras WHERE local = %s ORDER BY data_hora DESC LIMIT %s", (local, limite))
    else:
        cur.execute("SELECT * FROM leituras ORDER BY data_hora DESC LIMIT %s", (limite,))
    res = cur.fetchall()
    cur.close()
    conn.close()
    return res
