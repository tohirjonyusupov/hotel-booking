# P10 · Notification queue trace

## Slow sender measurement
The first direct-sender booking waits for `HOTEL_EMAIL_SECONDS`. A one-second sender makes the HTTP request take about one second although the room and reservation are already saved.

## Unbounded queue result
Before a bound, a 30-booking burst with a slow mail server can append all 30 confirmations. Memory grows by one Confirmation object per booking and the worker processes only one at a time. Nothing tells the app that work has become excessive.

## Bounded queue result
The queue is bounded by `HOTEL_QUEUE_CAPACITY` (100 by default). Each accepted booking still receives HTTP 201. Once the waiting queue is full, `sendConfirmation` is refused; the booking remains accepted and `notificationFailed` becomes true for that response.

The queue counters are:
- `queued`: confirmations waiting
- `working`: confirmations currently being sent
- `completed`: confirmations whose sender call finished
- `refused`: confirmations not accepted because the queue was full

## Shutdown
SIGINT and SIGTERM call `drain()` and wait for queued work before closing the process. The drain has a bounded timeout and does not preserve work across a process loss or host failure.
