// Send a burst of bookings to expose queue growth and backpressure.
import http from 'node:http';

const count = Number(process.argv[2] ?? 30);
const port = Number(process.env.HOTEL_PORT ?? 5080);

function post(index) {
  const day = String(index + 1).padStart(2, '0');
  const body = JSON.stringify({
    guestName: `Guest ${index + 1}`,
    guestEmail: `guest${index + 1}@example.com`,
    room: index % 2 === 0 ? 'R7' : 'R8',
    checkIn: `2030-01-${day}`,
    checkOut: `2030-01-${String(index + 2).padStart(2, '0')}`,
  });
  return new Promise((resolve, reject) => {
    const request = http.request({
      hostname: 'localhost', port, path: '/reservations', method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
    }, response => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { text += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, body: text }));
    });
    request.on('error', reject);
    request.end(body);
  });
}

const started = Date.now();
const results = await Promise.all(Array.from({ length: count }, (_, index) => post(index)));
const accepted = results.filter(result => result.status === 201).length;
console.log(`${count} bookings in ${(Date.now() - started)} ms: ${accepted} accepted, ${count - accepted} refused/unavailable`);
