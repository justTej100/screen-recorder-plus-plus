// Writes a file to the extension's private storage, using a background worker.

// onError is called once, with a message, if a write fails.
export function createFileWriter(fileName, onError) {
  const worker = new Worker('workers/file-writer.js');
  const unfinishedWrites = []; // writes at a position that the worker hasn't confirmed yet
  let errorMessage = null;
  let lastWrite = Promise.resolve();
  let markAsClosed;
  const closed = new Promise((resolve) => {
    markAsClosed = resolve;
  });

  function fail(message) {
    if (errorMessage !== null) {
      return;
    }
    errorMessage = message;
    for (const write of unfinishedWrites) {
      write.reject(new Error(message));
    }
    unfinishedWrites.length = 0;
    onError(message);
  }

  worker.onmessage = (event) => {
    const message = event.data;
    if (message.type === 'written') {
      const write = unfinishedWrites.shift();
      if (write) {
        write.resolve();
      }
    } else if (message.type === 'error') {
      fail(message.error);
    } else if (message.type === 'closed') {
      markAsClosed();
    }
  };

  worker.onerror = (event) => {
    fail(event.message || 'the file writer stopped');
    markAsClosed();
  };

  async function sendToWorker(blob, previousWrite) {
    await previousWrite; // keeps the pieces in order
    if (errorMessage !== null) {
      return;
    }
    try {
      const data = await blob.arrayBuffer();
      worker.postMessage({ type: 'write', data }, [data]);
    } catch (error) {
      fail(error.message);
    }
  }

  // Adds a piece to the end of the file.
  function append(blob) {
    lastWrite = sendToWorker(blob, lastWrite);
  }

  // Writes at an exact position. Finishes when the data is written.
  function writeAt(data, position) {
    return new Promise((resolve, reject) => {
      if (errorMessage !== null) {
        reject(new Error(errorMessage));
        return;
      }
      unfinishedWrites.push({ resolve, reject });
      worker.postMessage({ type: 'write', data, position }, [data]);
    });
  }

  // Finishes the file. Returns the error message if something went wrong, otherwise null.
  async function close() {
    await lastWrite;
    worker.postMessage({ type: 'close' });
    await closed;
    worker.terminate();
    return errorMessage;
  }

  worker.postMessage({ type: 'open', fileName });
  return { append, writeAt, close };
}
