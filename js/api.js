// --- API CALLERS ---
async function apiCall(action, payload) {
  try {
    const response = await fetch(GAS_API_URL, {
      method: 'POST', 
      headers: { 'Content-Type': 'application/json' }, 
      // SECURE: Removed the hardcoded secret. Cloudflare handles it now!
      body: JSON.stringify({ action: action, payload: payload })
    });
    const data = await response.json();
    if (data.error) throw new Error(data.error);
    if (!response.ok) throw new Error("Server Error: " + response.status);
    return data;
  } catch (err) { throw err; }
}

async function authCall(endpoint, payload) {
  try {
    const token = localStorage.getItem('plv_session_token');
    const response = await fetch(AUTH_API_URL + endpoint, {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json',
        'Authorization': token ? `Bearer ${token}` : ''
      },
      body: JSON.stringify(payload)
    });
    
    if (response.status === 401) {
      logoutUser(true);
      throw new Error("SESSION KILLED: Logged in from another device.");
    }
    
    return await response.json();
  } catch (err) { throw err; }
}