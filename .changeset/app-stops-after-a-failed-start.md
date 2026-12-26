---
'@ecopages/core': patch
---

Stopping an app is reliable in more cases:

- A server that `app.start()` started again while `app.stop()` was still running handles `SIGTERM` and `SIGINT` again. The next signal ended the process at once, with open requests cut off and no `onStop()` callback run.
- After an `app.start()` that failed, also because the port was taken, a program that goes on without the app gets the signals back, and `app.stop()` runs the `onStop()` callbacks.
- Async work in the `onMessage`, `onClose` and `onError` hooks of a WebSocket may finish before the `onStop()` callbacks run. A write in `onClose` was lost when a callback closed the database.
- A cached page that is rendering for a visitor who left may finish before the callbacks too.
