// Helpers shared by all pages.
const $ = (selector, root = document) => root.querySelector(selector);

function escapeHtml(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value ?? '').replace(/[&<>"']/g, (character) => entities[character]);
}

async function api(url, options = {}) {
  const { body, method = body ? 'POST' : 'GET' } = options;
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined
    });
  } catch {
    throw new Error('No connection to the server. Check your internet and try again.');
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(result.message || 'Something went wrong. Please try again.'), {
      status: response.status, result
    });
  }
  return result;
}

function toast(message, type = '') {
  const container = $('#toasts');
  const item = document.createElement('div');
  item.className = `toast ${type}`;
  item.textContent = message;
  container.append(item);
  // Opening the popover again keeps messages above an open dialog.
  if (container.matches(':popover-open')) container.hidePopover();
  container.showPopover();
  setTimeout(() => {
    item.remove();
    if (!container.children.length && container.matches(':popover-open')) container.hidePopover();
  }, 5000);
}

// Runs a form's request once at a time and shows errors inside the form.
function onSubmit(form, handler) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('button:not([type="button"])', form);
    const error = $('.form-error', form);
    if (error) error.hidden = true;
    button.disabled = true;
    try {
      await handler(Object.fromEntries(new FormData(form)), form);
    } catch (problem) {
      if (error) {
        error.textContent = problem.message;
        error.hidden = false;
      } else {
        toast(problem.message, 'error');
      }
    } finally {
      button.disabled = false;
    }
  });
}

// Event times are fest time (IST), whatever the visitor's own time zone is.
const toDate = (dateTime) => new Date(`${dateTime}:00+05:30`);

function formatDate(dateTime) {
  const date = toDate(dateTime);
  if (Number.isNaN(date.getTime())) return dateTime;
  return date.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit'
  });
}

const formatTime = (iso) => new Date(iso).toLocaleTimeString('en-IN', {
  timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit'
});

// Groups quick repeated calls into one.
function debounce(callback, delay = 250) {
  let timer;
  return () => {
    clearTimeout(timer);
    timer = setTimeout(callback, delay);
  };
}

document.addEventListener('click', (event) => {
  if (event.target.closest('[data-close]')) event.target.closest('dialog').close();
  else if (event.target.matches('dialog') && !event.target.querySelector('form')) event.target.close();
});

// Shows the login form or the page itself. Used by the staff pages.
async function startStaffPage(roles, start) {
  const show = (role) => {
    $('#login').hidden = true;
    $('#app').hidden = false;
    $('#logout').hidden = false;
    start(role);
  };

  $('#logout').addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' });
    location.reload();
  });
  onSubmit($('#login-form'), async (values) => {
    const { data } = await api('/api/auth/login', { body: values });
    if (!roles.includes(data.role)) {
      location.href = '/scanner.html';
      return;
    }
    show(data.role);
  });

  const { data } = await api('/api/auth/me').catch(() => ({ data: { role: null } }));
  if (roles.includes(data.role)) show(data.role);
  else $('#login').hidden = false;
}
