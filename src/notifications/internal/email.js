// Simulated mail server: counts messages and can wait like a real slow server.
export class EmailNotificationSender {
  constructor(sendSeconds = 0) {
    this.sendSeconds = Number(sendSeconds) || 0;
    this.sent = [];
  }

  get sentCount() {
    return this.sent.length;
  }

  async sendConfirmation(confirmation) {
    if (this.sendSeconds > 0) {
      await new Promise(resolve => setTimeout(resolve, this.sendSeconds * 1000));
    }
    this.sent.push(confirmation);
  }
}
