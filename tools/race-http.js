// Sends two bookings to the running app at the same moment.
import http from 'node:http';

const port = Number(process.env.HOTEL_PORT ?? 5080);

function post(guestName, guestEmail) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({
      guestName,
      guestEmail,
      room: 'R7',
      checkIn: '2026-11-12',
      checkOut: '2026-11-14',
    });
    const request = http.request({
      hostname: 'localhost',
      port,
      path: '/reservations',
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(body),
      },
    }, response => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { text += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, body: JSON.parse(text) }));
    });
    request.on('error', reject);
    request.end(body);
  });
}

console.log('Maya and Omar both book R7 for 12-14 Nov at the same moment...');
try {
  const [maya, omar] = await Promise.all([
    post('Maya', 'maya@example.com'),
    post('Omar', 'omar@example.com'),
  ]);
  console.log(`Maya: ${maya.status === 201 ? `Accepted ${maya.body.id}` : `Unavailable (${maya.status})`}`);
  console.log(`Omar: ${omar.status === 201 ? `Accepted ${omar.body.id}` : `Unavailable (${omar.status})`}`);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
