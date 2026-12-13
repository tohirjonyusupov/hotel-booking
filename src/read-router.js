export class ReadYourWritesRouter {
  constructor(primary, replica, windowMilliseconds = 5000) {
    this.primary = primary;
    this.replica = replica;
    this.windowMilliseconds = windowMilliseconds;
    this.cookieName = 'hotel-primary-until';
  }

  recentWrite(request) {
    const cookies = request?.headers?.cookie;
    if (!cookies) return false;
    const match = cookies.split(';').map(part => part.trim()).find(part => part.startsWith(`${this.cookieName}=`));
    if (!match) return false;
    const deadline = Number(match.slice(match.indexOf('=') + 1));
    return Number.isFinite(deadline) && Date.now() < deadline;
  }

  select(request) {
    return this.recentWrite(request) ? this.primary : this.replica;
  }

  route(request) {
    return this.select(request);
  }

  shouldUsePrimary(request) {
    return this.recentWrite(request);
  }

  choose(request) {
    return this.select(request);
  }

  markWrite(response) {
    const deadline = Date.now() + this.windowMilliseconds;
    response?.setHeader?.('Set-Cookie', `${this.cookieName}=${deadline}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.ceil(this.windowMilliseconds / 1000)}`);
  }
}

export const ReadRouter = ReadYourWritesRouter;
