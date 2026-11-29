import { formatDuration } from './timer.js';

const WIDTH = 1800;
const HEIGHT = 1272;
const CENTER = WIDTH / 2;
const gold = '#4fc47a';
const green = '#8cffab';
const ink = '#d0f5d9';
const serif = 'Georgia, "Times New Roman", serif';
const sans = 'system-ui, sans-serif';

function rectangle(context, inset, color, width) {
  context.strokeStyle = color;
  context.lineWidth = width;
  context.strokeRect(inset, inset, WIDTH - inset * 2, HEIGHT - inset * 2);
}

function flourish(context, x, y, flipX, flipY) {
  context.save();
  context.translate(x, y);
  context.scale(flipX, flipY);
  context.strokeStyle = gold;
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(4, 98);
  context.bezierCurveTo(9, 44, 36, 19, 101, 4);
  context.bezierCurveTo(75, 24, 68, 53, 36, 59);
  context.bezierCurveTo(22, 62, 23, 43, 39, 40);
  context.bezierCurveTo(62, 34, 58, 68, 24, 79);
  context.lineTo(4, 98);
  context.moveTo(4, 68);
  context.quadraticCurveTo(12, 14, 68, 4);
  context.moveTo(10, 40);
  context.quadraticCurveTo(17, 15, 40, 10);
  context.stroke();
  context.fillStyle = gold;
  for (const [dotX, dotY, radius] of [[9, 9, 4], [14, 118, 2.5], [118, 14, 2.5], [49, 74, 2.5]]) {
    context.beginPath();
    context.arc(dotX, dotY, radius, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();
}

function text(context, content, y, { size, family = serif, color = ink, weight = '', max = 1480 } = {}) {
  context.fillStyle = color;
  context.textAlign = 'center';
  let fontSize = size;
  do {
    context.font = `${weight} ${fontSize}px ${family}`.trim();
    if (context.measureText(content).width <= max || fontSize <= 20) break;
    fontSize -= 2;
  } while (true);
  context.fillText(content, CENTER, y, max);
}

function divider(context, y) {
  const gradient = context.createLinearGradient(390, y, 1410, y);
  gradient.addColorStop(0, '#4fc47a00');
  gradient.addColorStop(.5, gold);
  gradient.addColorStop(1, '#4fc47a00');
  context.strokeStyle = gradient;
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(390, y);
  context.lineTo(1410, y);
  context.stroke();
  context.fillStyle = gold;
  context.beginPath();
  context.moveTo(CENTER, y - 8);
  context.lineTo(CENTER + 9, y);
  context.lineTo(CENTER, y + 8);
  context.lineTo(CENTER - 9, y);
  context.fill();
}

function stamp(context) {
  const y = 1024;
  context.save();
  context.translate(CENTER, y);
  context.beginPath();
  for (let i = 0; i <= 294; i += 1) {
    const theta = i / 294 * Math.PI * 2;
    const radius = 72 + 4 * Math.cos(theta * 28);
    const x = Math.cos(theta) * radius;
    const posY = Math.sin(theta) * radius;
    if (i === 0) context.moveTo(x, posY);
    else context.lineTo(x, posY);
  }
  context.closePath();
  context.fillStyle = green;
  context.fill();
  context.strokeStyle = '#76e69a';
  context.lineWidth = 1.5;
  for (const radius of [59, 64]) {
    context.beginPath();
    context.arc(0, 0, radius, 0, 2 * Math.PI);
    context.stroke();
  }
  context.lineWidth = 2.2;
  context.beginPath();
  context.moveTo(-15, -20);
  context.lineTo(15, -20);
  context.moveTo(-15, 20);
  context.lineTo(15, 20);
  context.moveTo(-11, -20);
  context.bezierCurveTo(-11, -9, -9, -5, 0, 0);
  context.bezierCurveTo(9, 5, 11, 9, 11, 20);
  context.moveTo(11, -20);
  context.bezierCurveTo(11, -9, 9, -5, 0, 0);
  context.bezierCurveTo(-9, 5, -11, 9, -11, 20);
  context.moveTo(-6, 16);
  context.lineTo(6, 16);
  context.stroke();
  context.restore();
  text(context, 'D U A', y + 44, { size: 13, color: '#b9ffca', family: sans, weight: '700' });
}

function recipientLines(context, name) {
  context.font = `58px ${serif}`;
  if (context.measureText(name).width <= 1380) return [name];
  const tokens = name.split(' ');
  if (tokens.length === 1) return [name];
  let best = [name];
  let width = context.measureText(name).width;
  for (let index = 1; index < tokens.length; index += 1) {
    const candidate = [tokens.slice(0, index).join(' '), tokens.slice(index).join(' ')];
    const candidateWidth = Math.max(...candidate.map((line) => context.measureText(line).width));
    if (candidateWidth < width) {
      best = candidate;
      width = candidateWidth;
    }
  }
  return best;
}

export function drawCertificate({ name, receipt, url }) {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext('2d');
  const background = context.createRadialGradient(CENTER, HEIGHT / 2, 155, CENTER, HEIGHT / 2, 1080);
  background.addColorStop(0, '#133824');
  background.addColorStop(1, '#050d09');
  context.fillStyle = background;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  rectangle(context, 30, green, 5);
  rectangle(context, 43, gold, 2);
  rectangle(context, 54, gold, 1);
  flourish(context, 60, 60, 1, 1);
  flourish(context, WIDTH - 60, 60, -1, 1);
  flourish(context, 60, HEIGHT - 60, 1, -1);
  flourish(context, WIDTH - 60, HEIGHT - 60, -1, -1);

  text(context, 'DEPARTMENT OF UNPRODUCTIVE AFFAIRS', 148, { size: 34, color: green, family: sans, weight: '600' });
  divider(context, 192);
  text(context, 'CERTIFICATE OF WASTED LIFE', 303, { size: 73, color: green, weight: 'bold' });
  text(context, 'This officially certifies that', 392, { size: 38, weight: 'italic' });
  const names = recipientLines(context, name);
  names.forEach((line, index) => text(context, line, names.length > 1 ? 465 + 60 * index : 493, {
    size: names.length > 1 ? 62 : 85, color: green, max: 1410,
  }));
  text(context, 'has successfully wasted in this browser', 589, { size: 38, weight: 'italic' });
  text(context, formatDuration(receipt.seconds), 716, { size: 111, family: serif, color: green, weight: 'bold' });
  divider(context, 765);
  text(context, 'In recognition of outstanding dedication towards achieving absolutely nothing.', 835, { size: 35 });
  const date = new Intl.DateTimeFormat('en', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(receipt.issuedAt));
  text(context, 'Date of achievement: ' + date, 899, { size: 27, family: sans });
  text(context, 'Certificate ID: ' + receipt.id, 940, { size: 23, family: sans });
  stamp(context);
  text(context, 'Every second counts. Unfortunately.', 1147, { size: 31, color: green, weight: 'italic' });
  text(context, url, 1194, { size: 24, family: sans });
  return canvas;
}

export function toPng(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob(
    (blob) => blob ? resolve(blob) : reject(new Error('Canvas could not be encoded.')), 'image/png',
  ));
}

export async function toPdf(canvas) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  pdf.setProperties({ title: 'Certificate of Wasted Life', author: 'Department of Unproductive Affairs' });
  pdf.addImage(canvas.toDataURL('image/jpeg', .96), 'JPEG', 0, 0, 297, 210);
  return pdf.output('blob');
}

export function download(blob, filename) {
  const uri = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = uri;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(uri), 60_000);
}
