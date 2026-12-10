const form = document.getElementById('login-form');
const input = document.getElementById('password');
const error = document.getElementById('login-error');
const submit = document.getElementById('login-submit');

function showError(message) {
  error.textContent = message;
  error.hidden = false;
  input.setAttribute('aria-invalid', 'true');
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!input.value) {
    showError('Bitte Passwort eingeben.');
    input.focus();
    return;
  }
  submit.disabled = true;
  submit.innerHTML = '<span class="spinner" aria-hidden="true"></span>Anmelden';
  error.hidden = true;
  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: input.value }),
      credentials: 'same-origin',
    });
    if (res.ok) {
      location.replace('/');
      return;
    }
    let msg = 'Anmeldung fehlgeschlagen.';
    try { msg = (await res.json()).error || msg; } catch { /* ignore */ }
    showError(msg);
    input.select();
  } catch {
    showError('Keine Verbindung zum Server.');
  }
  submit.disabled = false;
  submit.textContent = 'Anmelden';
});

input.addEventListener('input', () => {
  input.removeAttribute('aria-invalid');
  error.hidden = true;
});
