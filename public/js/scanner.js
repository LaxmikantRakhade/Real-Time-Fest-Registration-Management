let scanner = null;
let audio = null;
let lastScan = { text: '', time: 0 };

function beep(isGood) {
  audio ??= new AudioContext();
  const oscillator = audio.createOscillator();
  const volume = audio.createGain();
  oscillator.type = isGood ? 'sine' : 'sawtooth';
  oscillator.frequency.setValueAtTime(isGood ? 660 : 170, audio.currentTime);
  if (isGood) oscillator.frequency.setValueAtTime(990, audio.currentTime + 0.1);
  volume.gain.setValueAtTime(0.25, audio.currentTime);
  volume.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.4);
  oscillator.connect(volume).connect(audio.destination);
  oscillator.start();
  oscillator.stop(audio.currentTime + 0.4);
}

function showVerdict(tone, title, body = '') {
  $('#verdict').className = `verdict ${tone}`;
  $('#verdict').innerHTML = `<h2>${escapeHtml(title)}</h2>${body}`;
  $('#verdict').scrollIntoView({ block: 'nearest' });
}

function passDetails(pass) {
  const members = pass.team_members.map((member) => member.name);
  return `
    <p><strong>${escapeHtml(pass.event_title)}</strong><br>${escapeHtml(formatDate(pass.date_time))}, ${escapeHtml(pass.venue)}</p>
    <p class="small">${escapeHtml(pass.college)}, ${escapeHtml(pass.department)}<br><span class="mono">${escapeHtml(pass.id)}</span></p>
    ${pass.team_name ? `<p class="small">Team ${escapeHtml(pass.team_name)}${members.length ? `: ${escapeHtml(members.join(', '))}` : ''}</p>` : ''}
    ${pass.registration_fee ? `<p><strong>Collect ₹${pass.registration_fee}</strong></p>` : ''}`;
}

async function checkPass(value) {
  try {
    const { data: pass } = await api('/api/checkin/verify', { body: { qr_data: value } });
    if (pass.already_checked_in) {
      beep(false);
      showVerdict('bad', 'Already used', `<p>${escapeHtml(pass.participant_name)} came in at ${formatTime(pass.checkin_time)}.</p>${passDetails(pass)}`);
    } else if (pass.status !== 'CONFIRMED') {
      beep(false);
      showVerdict('bad', pass.status === 'WAITLISTED' ? 'Still on the waitlist' : 'Registration cancelled', `<p>${escapeHtml(pass.participant_name)}</p>${passDetails(pass)}`);
    } else {
      showVerdict('', pass.participant_name, `${passDetails(pass)}
        <button class="btn block" type="button" data-admit="${escapeHtml(pass.id)}">Let in</button>`);
      $('[data-admit]').focus();
    }
  } catch (error) {
    if (error.status === 401) location.reload();
    beep(false);
    showVerdict('bad', 'Pass not accepted', `<p>${escapeHtml(error.message)}</p>`);
  }
}

$('#verdict').addEventListener('click', async (event) => {
  const id = event.target.dataset.admit;
  if (!id) return;
  event.target.disabled = true;
  try {
    const { data, event_stats: stats } = await api('/api/checkin/confirm', { body: { pass_id: id } });
    beep(true);
    showVerdict('good', `${data.participant_name} is in`,
      `<p>${stats.total_checked_in} of ${stats.total_registered} have arrived for ${escapeHtml(data.event_title)}.</p>`);
  } catch (error) {
    beep(false);
    showVerdict('bad', 'Do not let in', `<p>${escapeHtml(error.message)}</p>`);
  }
});

$('#manual-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = event.target.elements.pass_id;
  await checkPass(input.value.trim());
  input.value = '';
});

function onScan(text) {
  // The camera reads the same code many times a second.
  if (text === lastScan.text && Date.now() - lastScan.time < 4000) return;
  lastScan = { text, time: Date.now() };
  checkPass(text);
}

$('#camera').addEventListener('click', async (event) => {
  const button = event.target;
  button.disabled = true;
  try {
    if (scanner) {
      await scanner.stop();
      scanner = null;
      $('#reader').innerHTML = '<p class="muted">Camera is off</p>';
    } else {
      $('#reader').innerHTML = '';
      const next = new Html5Qrcode('reader');
      const qrbox = (width, height) => {
        const size = Math.max(50, Math.floor(Math.min(width, height) * 0.75));
        return { width: size, height: size };
      };
      await next.start({ facingMode: 'environment' }, { fps: 10, qrbox }, onScan, () => {});
      scanner = next;
    }
  } catch {
    $('#reader').innerHTML = '<p class="muted">The camera could not start. Allow camera access, or type the pass ID.</p>';
  }
  button.textContent = scanner ? 'Stop camera' : 'Start camera';
  button.disabled = false;
});

async function loadRecent() {
  const { data } = await api('/api/checkin/recent').catch(() => ({ data: null }));
  if (!data) return;
  $('#recent').innerHTML = data.map((item) => `<li><span><strong>${escapeHtml(item.participant_name)}</strong><br>
    <span class="muted small">${escapeHtml(item.event_title)}</span></span><span class="nowrap">${formatTime(item.checkin_time)}</span></li>`).join('')
    || '<li class="muted">Nobody has arrived yet</li>';
}

startStaffPage(['admin', 'volunteer'], (role) => {
  if (role !== 'admin') $('.site-nav a[href="/admin.html"]').hidden = true;
  const socket = io();
  socket.on('connect', loadRecent);
  socket.on('participant_checked_in', loadRecent);
  socket.on('registrations_changed', loadRecent);
});
