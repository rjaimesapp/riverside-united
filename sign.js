// Puts a drawn signature on the Chinese consent form. Everything happens on the player's own device; nothing is uploaded.

// Where 本人 ______ sits on images/consent-form.jpg, in that picture's pixels.
const LINE = { left: 225, bottom: 1388, width: 650, height: 125 };

export function startSigning(form, players) {
  const pad = form.querySelector('canvas'), pen = pad.getContext('2d');
  const error = form.querySelector('.error'), done = form.querySelector('.done');
  form.elements.player.append(...players.map(p => new Option(`${p.number ?? '–'}  ${p.name}`, p.id)));
  let ink; // the smallest box around everything drawn

  const clear = () => {
    pen.clearRect(0, 0, pad.width, pad.height);
    ink = undefined;
    done.hidden = true;
  };
  const point = e => {
    const r = pad.getBoundingClientRect();
    return [(e.clientX - r.left) * pad.width / r.width, (e.clientY - r.top) * pad.height / r.height];
  };
  const draw = e => {
    const [x, y] = point(e);
    pen.lineTo(x, y);
    pen.stroke();
    ink = ink
      ? { left: Math.min(ink.left, x), top: Math.min(ink.top, y), right: Math.max(ink.right, x), bottom: Math.max(ink.bottom, y) }
      : { left: x, top: y, right: x, bottom: y };
  };

  Object.assign(pen, { lineWidth: 7, lineCap: 'round', lineJoin: 'round', strokeStyle: '#111' });
  pad.addEventListener('pointerdown', e => {
    pad.setPointerCapture(e.pointerId);
    done.hidden = true;
    pen.beginPath();
    pen.moveTo(...point(e));
    draw(e);
  });
  pad.addEventListener('pointermove', e => pad.hasPointerCapture(e.pointerId) && draw(e));
  form.querySelector('[data-clear]').addEventListener('click', clear);
  form.elements.player.addEventListener('change', () => done.hidden = true);

  form.addEventListener('submit', async e => {
    e.preventDefault();
    error.textContent = '';
    if (!ink || ink.right - ink.left < 60) return void (error.textContent = 'Sign your name in the box first.');
    try {
      const player = players.find(p => p.id === form.elements.player.value);
      const page = new Image();
      page.src = 'images/consent-form.jpg';
      await page.decode();
      const sheet = Object.assign(document.createElement('canvas'), { width: page.naturalWidth, height: page.naturalHeight });
      const ctx = sheet.getContext('2d');
      ctx.drawImage(page, 0, 0);
      const edge = 6, x = ink.left - edge, y = ink.top - edge, w = ink.right - ink.left + 2 * edge, h = ink.bottom - ink.top + 2 * edge;
      const scale = Math.min(LINE.width / w, LINE.height / h);
      ctx.drawImage(pad, x, y, w, h, LINE.left, LINE.bottom - h * scale, w * scale, h * scale);

      const name = `${player.number ?? ''}_${player.name}.jpg`; // the league needs the kit number in the file name
      const url = sheet.toDataURL('image/jpeg', 0.92);
      const file = new File([await new Promise(r => sheet.toBlob(r, 'image/jpeg', 0.92))], name, { type: 'image/jpeg' });
      done.querySelector('img').src = url;
      Object.assign(done.querySelector('a'), { href: url, download: name });
      const send = done.querySelector('button');
      send.hidden = !navigator.canShare?.({ files: [file] });
      send.onclick = () => navigator.share({ files: [file] }).catch(() => {}); // closing the share menu counts as an error
      done.hidden = false;
      done.scrollIntoView({ block: 'start' });
    } catch {
      error.textContent = 'Couldn’t make the form. Reload the page and try again, or print the form and sign it by hand.';
    }
  });
}
