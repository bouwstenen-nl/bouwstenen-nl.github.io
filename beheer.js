import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, setPersistence, browserLocalPersistence }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, collection, doc, onSnapshot, setDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";
import { WEDERVERKOPER, BEHEERDERS } from "./wederverkoper.js";

const fb = initializeApp(firebaseConfig);
const auth = getAuth(fb), fs = getFirestore(fb);
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
const num = v => { const n = parseFloat(String(v ?? "").replace(/\s/g, "").replace(",", ".")); return isFinite(n) ? n : null; };
const eur = n => "€ " + (Number(n) % 1 ? Number(n).toFixed(2).replace(".", ",") : `${Number(n)},-`);
const fmtIn = n => n === null || n === undefined || n === "" ? "" : String(n).replace(".", ",");

const S = { aantal: null, onlyStock: false, items: [], saved: { standaard: 0, perSet: {} }, std: "", per: {}, dirty: false, q: "", unsub: [] };

/* ---------- inloggen ---------- */
setPersistence(auth, browserLocalPersistence).catch(() => {});
$("login").onsubmit = async e => {
  e.preventDefault(); $("lErr").textContent = "";
  const naam = $("lNaam").value.trim().toLowerCase().replace(/\s+/g, "");
  try { await signInWithEmailAndPassword(auth, `${naam}@bouwset.app`, $("lPw").value); }
  catch (err) {
    const c = err?.code || "";
    $("lErr").textContent = c.includes("network") ? "Geen internet. Probeer het opnieuw."
      : c.includes("too-many") ? "Te vaak geprobeerd. Wacht een paar minuten." : "Naam of wachtwoord klopt niet.";
  }
};
$("logout").onclick = () => signOut(auth);
async function sha(t){ const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join(""); }
onAuthStateChanged(auth, async user => {
  S.unsub.forEach(u => u()); S.unsub = [];
  const naam = (user?.email || "").split("@")[0];
  const beheerder = !!user && BEHEERDERS.includes(await sha("bouwset:" + user.email));
  const ok = !!user && user.email.endsWith("@bouwset.app") && (naam === WEDERVERKOPER || beheerder);
  $("who").textContent = ok && naam !== WEDERVERKOPER ? `Ingelogd als beheerder. Je past de prijzen van ${WEDERVERKOPER[0].toUpperCase() + WEDERVERKOPER.slice(1)} aan.` : "";
  $("who").hidden = !$("who").textContent;
  if (user && !ok){ signOut(auth); $("lErr").textContent = "Dit account hoort niet bij deze site."; }
  $("login").hidden = !!ok; $("app").hidden = !ok; $("savebar").hidden = true;
  if (ok){ $("lPw").value = ""; start(); }
});

/* ---------- gegevens ---------- */
function start(){
  S.unsub.push(
    onSnapshot(collection(fs, "shop"), snap => {
      S.items = snap.docs.filter(d => !d.id.startsWith("_")).map(d => ({ id: d.id, ...d.data() })).filter(i => i.naam)
        .sort((a, b) => String(a.thema).localeCompare(String(b.thema), "nl") || a.naam.localeCompare(b.naam, "nl"));
      render();
    }, () => { $("list").innerHTML = `<div class="msg">De sets kunnen nu niet geladen worden. Probeer het later opnieuw.</div>`; }),
    onSnapshot(doc(fs, "voorraadwv", "alles"), d => { S.aantal = d.exists() ? d.data().aantal || {} : null; render(); }, () => { S.aantal = null; render(); }),
    onSnapshot(doc(fs, "reseller", WEDERVERKOPER), d => {
      S.saved = d.exists() ? { standaard: Number(d.data().standaard) || 0, perSet: d.data().perSet || {} } : { standaard: 0, perSet: {} };
      if (!S.dirty){ S.std = fmtIn(S.saved.standaard); S.per = Object.fromEntries(Object.entries(S.saved.perSet).map(([k, v]) => [k, fmtIn(v)])); $("std").value = S.std; render(); }
    })
  );
}

const stdVal = () => num(S.std) ?? 0;
const opslagVan = id => { const v = num(S.per[id]); return v === null ? stdVal() : v; };

const aantalVan = i => S.aantal ? (Number(S.aantal[i.id]) || 0) : (i.status === "uitverkocht" ? 0 : null);
function updCount(){
  const apart = Object.values(S.per).filter(v => num(v) !== null).length;
  const opv = S.aantal ? S.items.filter(i => aantalVan(i) > 0) : null;
  const stuks = opv ? opv.reduce((a, i) => a + aantalVan(i), 0) : null;
  $("count").textContent = [opv ? `${opv.length} sets op voorraad (${stuks} stuks)` : `${S.items.length} sets`,
    apart ? `${apart} met eigen opslag` : "allemaal standaard opslag"].join(" · ");
}
function render(){
  const q = S.q.trim().toLowerCase();
  const list = S.items.filter(i => (!q || i.naam.toLowerCase().includes(q) || String(i.nummer).includes(q)) && (!S.onlyStock || aantalVan(i) !== 0));
  updCount();
  if (!S.items.length){ $("list").innerHTML = `<div class="msg">Sets laden…</div>`; return; }
  let html = "", thema = null;
  for (const i of list){
    if (i.thema !== thema){ if (thema !== null) html += `</div>`; thema = i.thema; html += `<h2 class="th">${esc(thema || "Overig")}</h2><div class="rows">`; }
    const eigen = num(S.per[i.id]) !== null, n = aantalVan(i);
    const vrd = n === null ? "" : n > 0 ? `<span class="vrd ok">${n} op voorraad</span>` : `<span class="vrd out">Uitverkocht</span>`;
    html += `<div class="prow ${eigen ? "eigen" : ""} ${n === 0 ? "leeg" : ""}">
      <span class="pthumb">${i.foto ? `<img src="${esc(i.foto)}" alt="" loading="lazy">` : ""}</span>
      <span class="pinfo"><b>${esc(i.naam)}</b><span class="note">nr. ${esc(i.nummer)}</span>${vrd}</span>
      <label class="pop"><span class="sr">Opslag ${esc(i.naam)}</span><span class="eur sm"><b>+€</b><input data-id="${esc(i.id)}" inputmode="decimal" value="${esc(S.per[i.id] ?? "")}" placeholder="${fmtIn(stdVal())}"></span></label>
      <span class="pend"><span class="num">${eur(i.prijs)}</span><span class="klant num" data-end="${esc(i.id)}">klant betaalt ${eur((Number(i.prijs) || 0) + opslagVan(i.id))}</span></span>
    </div>`;
  }
  if (thema !== null) html += `</div>`;
  $("list").innerHTML = html || `<div class="msg">Geen sets gevonden.</div>`;
}

function markDirty(){ S.dirty = true; $("savebar").hidden = false; $("saveMsg").textContent = "Je hebt wijzigingen die nog niet zijn opgeslagen."; }
$("std").addEventListener("input", e => { S.std = e.target.value; markDirty(); render(); });
$("list").addEventListener("input", e => {
  const id = e.target.dataset.id; if (!id) return;
  S.per[id] = e.target.value; markDirty();
  const it = S.items.find(x => x.id === id);
  $("list").querySelector(`[data-end="${CSS.escape(id)}"]`).textContent = "klant betaalt " + eur((Number(it.prijs) || 0) + opslagVan(id));
  e.target.closest(".prow").classList.toggle("eigen", num(e.target.value) !== null);
  updCount();
});
$("q").addEventListener("input", e => { S.q = e.target.value; render(); });
$("onlyStock").addEventListener("change", e => { S.onlyStock = e.target.checked; render(); });

$("save").onclick = async () => {
  const standaard = num(S.std);
  if (standaard === null && S.std.trim() !== ""){ $("saveMsg").textContent = "Vul bij standaard opslag een bedrag in, bijv. 25."; return; }
  const perSet = {};
  for (const [k, v] of Object.entries(S.per)){ const n = num(v); if (n !== null) perSet[k] = n; }
  $("save").disabled = true; $("saveMsg").textContent = "Opslaan…";
  try {
    await setDoc(doc(fs, "reseller", WEDERVERKOPER), { standaard: standaard ?? 0, perSet, bijgewerkt: new Date().toISOString() });
    S.dirty = false; $("saveMsg").textContent = "Opgeslagen. Je site toont de nieuwe prijzen.";
    setTimeout(() => { if (!S.dirty) $("savebar").hidden = true; }, 2500);
  } catch (err) {
    $("saveMsg").textContent = (err?.code || "").includes("permission") ? "Geen toestemming om op te slaan. Vraag de beheerder de regels te controleren." : "Opslaan lukte niet. Probeer het opnieuw.";
  } finally { $("save").disabled = false; }
};
addEventListener("beforeunload", e => { if (S.dirty){ e.preventDefault(); e.returnValue = ""; } });
