// src/api.js
// The HTTP API: three endpoints that turn HTTP requests into BookingService calls and back.
// It lives outside the four modules and uses only their public contracts. main.js decides which
// store the endpoints use, through unitOfWork:
//
//   unitOfWork(work)   runs one request's work with a BookingService, then saves what changed
import fs from 'node:fs';
import express from 'express';

export function createApi(rooms, unitOfWork) {
  const app = express();
  app.use(express.json());

  app.get('/openapi.yaml', (request, response) => {
    response.type('application/yaml').send(fs.readFileSync('docs/openapi.yaml', 'utf8'));
  });

  return app;
}