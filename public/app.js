const tw = document.createElement("script");
tw.src = "https://" + "https://tailwindcss.com";
document.head.appendChild(tw);

const ch = document.createElement("script");
ch.src = "https://" + "cdn.jsdelivr.net/npm/chart.js";
ch.onload = () => {
  carregarDados();
  setInterval(carregarDados, 60000);
};
document.head.appendChild(ch);


let localAtual = "casa";
let chartInstance = null;

function mudarLocal(novoLocal) {
  localAtual = novoLocal;
  document.getElementById("btn-casa").className = novoLocal === "casa"
    ? "px-3 py-1.5 rounded-md bg-amber-500 text-slate-950 font-semibold"
    : "px-3 py-1.5 rounded-md text-slate-400";
  document.getElementById("btn-terreno").className = novoLocal === "terreno"
    ? "px-3 py-1.5 rounded-md bg-emerald-500 text-slate-950 font-semibold"
    : "px-3 py-1.5 rounded-md text-slate-400";
  carregarDados();
}

function pontoOrvalho(t, h) {
  const alfa = ((17.27 * t) / (237.7 + t)) + Math.log(h / 100.0);
  return ((237.7 * alfa) / (17.27 - alfa)).toFixed(1);
}

async function carregarDados() {
  const resp = await fetch(`/historico?local=${localAtual}&limite=4500`);
  const dados = await resp.json();
  const tbody = document.getElementById("tabela-dias");
  tbody.innerHTML = "";
  if (!dados || !dados.length) return;

  const atual = dados[0];
  document.getElementById("ultima-atualizacao").textContent = `${atual.local.toUpperCase()} • ${atual.data_hora.replace("T", " ")}`;
  document.getElementById("temp-atual").textContent = `${atual.temperatura.toFixed(1)} °C`;
  document.getElementById("hum-atual").textContent = `${atual.humidade}%`;
  document.getElementById("orvalho-atual").textContent = `Orvalho: ${pontoOrvalho(atual.temperatura, atual.humidade)} °C`;
  document.getElementById("bateria-atual").textContent = atual.bateria ? `${atual.bateria}%` : "N/D";
  document.getElementById("total-registos").textContent = `${dados.length} leituras`;

  const elGeada = document.getElementById("estado-geada");
  elGeada.textContent = atual.temperatura <= 2.0 ? "RISCO DE GEADA" : "Sem risco";
  elGeada.className = atual.temperatura <= 2.0 ? "text-lg font-bold text-rose-400 mt-3" : "text-lg font-semibold text-emerald-400 mt-3";

  const porDia = {};
  dados.forEach(r => {
    const d = r.data_hora.slice(0, 10);
    if (!porDia[d]) porDia[d] = [];
    porDia[d].push(r);
  });

  Object.keys(porDia).sort().reverse().forEach((dia, idx) => {
    const regs = porDia[dia];
    const minR = regs.reduce((a, b) => a.temperatura < b.temperatura ? a : b);
    const maxR = regs.reduce((a, b) => a.temperatura > b.temperatura ? a : b);
    const medT = (regs.reduce((s, r) => s + r.temperatura, 0) / regs.length).toFixed(2);
    const medH = (regs.reduce((s, r) => s + r.humidade, 0) / regs.length).toFixed(1);

    if (idx === 0) {
      document.getElementById("minmax-hoje").textContent = `Mín: ${minR.temperatura}° | Máx: ${maxR.temperatura}°`;
    }

    const row = tbody.insertRow();
    row.className = "hover:bg-slate-800/40";
    [
      dia,
      `${minR.temperatura.toFixed(1)} °C (${minR.data_hora.slice(11, 16)})`,
      `${maxR.temperatura.toFixed(1)} °C (${maxR.data_hora.slice(11, 16)})`,
      `${medT} °C`,
      `${medH}%`,
      regs.length
    ].forEach(val => {
      const cell = row.insertCell();
      cell.className = "px-6 py-3.5 text-slate-200";
      cell.textContent = val;
    });
  });

  const u24 = dados.slice(0, 1440).reverse();
  const ctx = document.getElementById("graficoClima").getContext("2d");
  if (chartInstance) chartInstance.destroy();
  chartInstance = new Chart(ctx, {
    type: "line",
    data: {
      labels: u24.map(r => r.data_hora.slice(11, 16)),
      datasets: [
        { label: "Temp (°C)", data: u24.map(r => r.temperatura), borderColor: "#fbbf24", borderWidth: 2, pointRadius: 0, yAxisID: "y" },
        { label: "Hum (%)", data: u24.map(r => r.humidade), borderColor: "#38bdf8", borderWidth: 1.5, pointRadius: 0, yAxisID: "y1" }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: { ticks: { color: "#94a3b8", maxTicksLimit: 12 }, grid: { color: "#1e293b" } },
        y: { position: "left", ticks: { color: "#fbbf24" }, grid: { color: "#1e293b" } },
        y1: { position: "right", min: 0, max: 100, ticks: { color: "#38bdf8" }, grid: { drawOnChartArea: false } }
      }
    }
  });
}

async function enviarCSV() {
  const file = document.getElementById("csv-file").files[0];
  const key = document.getElementById("api-key-input").value;
  const st = document.getElementById("csv-status");
  if (!file || !key) { st.textContent = "Falta ficheiro ou API_KEY."; return; }
  const fd = new FormData();
  fd.append("ficheiro", file);
  const resp = await fetch("/upload-csv?local=terreno", { method: "POST", headers: { "x-api-key": key }, body: fd });
  const res = await resp.json();
  st.textContent = resp.ok ? `Importados: ${res.novos_registos_importados}` : `Erro: ${res.detail}`;
}


