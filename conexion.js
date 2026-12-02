"use strict";

// Clave publicable: no contiene privilegios secretos.
const SUPABASE_URL = "https://dxkqnezolncbfhsmstto.supabase.co";
const SUPABASE_KEY = "sb_publishable_5FzNq8qF9j5W8b20nhhaVA_LtlflxA5";

async function databaseRequest(path, options = {}) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      "Content-Type": "application/json",
      ...options.headers
    }
  });
  const text = await response.text();
  let result = null;
  if (text) {
    try { result = JSON.parse(text); }
    catch { throw new Error("La base de datos devolvió una respuesta inválida."); }
  }
  if (!response.ok) throw new Error(result && result.message ? result.message : `Error de conexión (${response.status}).`);
  return result;
}

function databaseRpc(name, params) {
  return databaseRequest(`rpc/${name}`, { method: "POST", body: JSON.stringify(params) });
}
