// Sends a message about 30 times a second. Chrome slows down timers in background tabs, but not in workers.

const MILLISECONDS_PER_FRAME = 33;

setInterval(() => postMessage('tick'), MILLISECONDS_PER_FRAME);
