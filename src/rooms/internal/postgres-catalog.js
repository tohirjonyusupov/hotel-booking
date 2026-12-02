import { Room } from '../index.js';

export class PostgresRoomCatalog {
  #pool;

  constructor(pool) {
    this.#pool = pool;
  }

  async all() {
    const result = await this.#pool.query('SELECT number, type FROM rooms ORDER BY number');
    return result.rows.map(row => new Room(row.number, row.type));
  }
}
