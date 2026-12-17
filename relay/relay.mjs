// Built from relay/src/relay.mts by pnpm build:relay; do not edit.
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// node_modules/.pnpm/shebang-regex@3.0.0/node_modules/shebang-regex/index.js
var require_shebang_regex = __commonJS({
  "node_modules/.pnpm/shebang-regex@3.0.0/node_modules/shebang-regex/index.js"(exports, module) {
    "use strict";
    module.exports = /^#!(.*)/;
  }
});

// node_modules/.pnpm/shebang-command@2.0.0/node_modules/shebang-command/index.js
var require_shebang_command = __commonJS({
  "node_modules/.pnpm/shebang-command@2.0.0/node_modules/shebang-command/index.js"(exports, module) {
    "use strict";
    var shebangRegex = require_shebang_regex();
    module.exports = (string3 = "") => {
      const match = string3.match(shebangRegex);
      if (!match) {
        return null;
      }
      const [path3, argument] = match[0].replace(/#! ?/, "").split(" ");
      const binary = path3.split("/").pop();
      if (binary === "env") {
        return argument;
      }
      return argument ? `${binary} ${argument}` : binary;
    };
  }
});

// relay/src/relay.mts
import { appendFileSync, mkdirSync as mkdirSync2 } from "node:fs";
import { dirname } from "node:path";
import { Readable, Writable } from "node:stream";

// node_modules/.pnpm/@agentclientprotocol+sdk@2.15.0_zod@4.6.7/node_modules/@agentclientprotocol/sdk/dist/core/jsonrpc.js
var CANCEL_REQUEST_METHOD = "$/cancel_request";
function treatSessionNotFoundAsSuccess(method, response, success) {
  if (method !== "session/close" && method !== "session/delete") {
    return response;
  }
  return response.catch((error2) => {
    if (error2 instanceof RequestError && error2.code === -32002) {
      return success();
    }
    throw error2;
  });
}
function isRequestMessage(value) {
  return isJsonRpcEnvelope(value) && "id" in value && typeof value["method"] === "string" && isJsonRpcId(value["id"]);
}
function isResponseMessage(value) {
  if (!isJsonRpcEnvelope(value) || "method" in value) {
    return false;
  }
  if (!("id" in value) || !isJsonRpcId(value["id"])) {
    return false;
  }
  const hasResult = Object.hasOwn(value, "result");
  const hasError = Object.hasOwn(value, "error");
  if (hasResult === hasError) {
    return false;
  }
  return !hasError || isErrorResponse(value["error"]);
}
function isNotificationMessage(value) {
  return isJsonRpcEnvelope(value) && !("id" in value) && typeof value["method"] === "string";
}
function isRecord(value) {
  return typeof value === "object" && value !== null;
}
function isJsonRpcEnvelope(value) {
  return isRecord(value) && value["jsonrpc"] === "2.0";
}
function isJsonRpcId(value) {
  return value === null || typeof value === "string" || typeof value === "number" && Number.isFinite(value);
}
function isResponseShapedMessage(value) {
  return isRecord(value) && !("method" in value) && ("id" in value || "result" in value || "error" in value);
}
function cancelRequestId(params) {
  if (!isRecord(params) || !isJsonRpcId(params["requestId"])) {
    return void 0;
  }
  return params["requestId"];
}
function isErrorResponse(value) {
  return isRecord(value) && typeof value["code"] === "number" && Number.isInteger(value["code"]) && typeof value["message"] === "string";
}
var Handled = {
  /**
   * Marks a message as handled.
   */
  yes() {
    return { handled: true };
  },
  /**
   * Leaves a message unhandled so later handlers can process it.
   */
  no(message, retry = false) {
    return { handled: false, message, retry };
  }
};
var taskChannel;
var tasksAwaited = [];
function openTaskChannel() {
  const { port1: receiver, port2: sender } = new MessageChannel();
  const channel = { sender, receiver };
  receiver.onmessage = () => {
    tasksAwaited.shift()?.();
    if (tasksAwaited.length > 0) {
      return;
    }
    if (channel.receiver.unref) {
      channel.receiver.unref();
    } else {
      channel.receiver.close();
      taskChannel = void 0;
    }
  };
  return channel;
}
function nextTask() {
  return new Promise((resolve) => {
    if (typeof MessageChannel !== "function") {
      if (typeof setImmediate === "function") {
        setImmediate(resolve);
      } else {
        setTimeout(resolve, 0);
      }
      return;
    }
    taskChannel ??= openTaskChannel();
    if (tasksAwaited.push(resolve) === 1) {
      taskChannel.receiver.ref?.();
    }
    taskChannel.sender.postMessage(void 0);
  });
}
function rejectedPromise(error2) {
  const promise = Promise.reject(error2);
  promise.catch(() => {
  });
  return promise;
}
function errorDetails(error2) {
  if (error2 instanceof Error) {
    return error2.message;
  }
  if (typeof error2 === "object" && error2 != null && "message" in error2 && typeof error2.message === "string") {
    return error2.message;
  }
  return void 0;
}
function isZodError(error2) {
  return typeof error2 === "object" && error2 !== null && "name" in error2 && error2.name === "ZodError" && "issues" in error2 && Array.isArray(error2.issues) && "format" in error2 && typeof error2.format === "function";
}
function describeInvalidMessage(message) {
  if (Array.isArray(message)) {
    return { type: "array" };
  }
  if (isRecord(message)) {
    return { type: "object", keys: Object.keys(message) };
  }
  return { type: message === null ? "null" : typeof message };
}
function errorToResult(error2) {
  if (error2 instanceof RequestError) {
    return error2.toResult();
  }
  if (isZodError(error2)) {
    return RequestError.invalidParams(error2.format()).toResult();
  }
  const details = errorDetails(error2);
  try {
    return RequestError.internalError(details ? JSON.parse(details) : {}).toResult();
  } catch {
    return RequestError.internalError({ details }).toResult();
  }
}
function requestCancelledError(reason2) {
  if (reason2 instanceof RequestError && reason2.code === -32800) {
    return reason2;
  }
  return RequestError.requestCancelled(reason2);
}
function errorToRequestResult(error2, signal) {
  const requestCancelled = abortErrorToRequestCancelled(error2, signal);
  return requestCancelled ? requestCancelled.toResult() : errorToResult(error2);
}
function abortErrorToRequestCancelled(error2, signal) {
  if (!signal.aborted || !isAbortError(error2)) {
    return void 0;
  }
  return requestCancelledError(signal.reason);
}
function isAbortError(error2) {
  if (typeof error2 !== "object" || error2 === null) {
    return false;
  }
  const maybeAbortError = error2;
  return maybeAbortError.name === "AbortError" || maybeAbortError.code === "ABORT_ERR";
}
var RequestResponder = class {
  id;
  sendResult;
  signal;
  finishRequest;
  didRespond = false;
  constructor(id, sendResult, signal = new AbortController().signal, finishRequest) {
    this.id = id;
    this.sendResult = sendResult;
    this.signal = signal;
    this.finishRequest = finishRequest;
  }
  /**
   * Whether this request has already received a response.
   */
  get responded() {
    return this.didRespond;
  }
  /**
   * Sends a successful JSON-RPC response.
   */
  respond(response) {
    return this.respondWithResult({ result: response ?? null });
  }
  /**
   * Sends an error JSON-RPC response.
   */
  respondWithError(error2) {
    const errorResponse = error2 instanceof RequestError ? error2.toErrorResponse() : error2;
    return this.respondWithResult({ error: errorResponse });
  }
  /**
   * Sends a complete JSON-RPC result payload.
   */
  respondWithResult(result2) {
    if (this.didRespond) {
      return rejectedPromise(new Error("JSON-RPC request already responded"));
    }
    this.didRespond = true;
    return this.sendResult(result2).finally(() => {
      this.finishRequest?.();
    });
  }
};
var nullIdResponders = /* @__PURE__ */ new WeakSet();
function isV2RequestId(value) {
  return typeof value === "string" || Number.isInteger(value);
}
function respondWithNullId(responder, error2) {
  nullIdResponders.add(responder);
  return responder.respondWithError(error2);
}
var HandlerRegistration = class {
  disposeHandler;
  active = true;
  constructor(disposeHandler) {
    this.disposeHandler = disposeHandler;
  }
  /**
   * Unregisters the associated handler.
   */
  dispose() {
    if (!this.active) {
      return;
    }
    this.active = false;
    this.disposeHandler();
  }
  /**
   * Supports explicit resource management with `using`.
   */
  [Symbol.dispose]() {
    this.dispose();
  }
  /**
   * Returns this registration for call sites that intentionally keep it active.
   */
  runIndefinitely() {
    return this;
  }
};
var ConnectionContext = class {
  connection;
  constructor(connection) {
    this.connection = connection;
  }
  /**
   * Sends a request over the connection.
   */
  sendRequest(method, params, mapResponse, options) {
    return this.connection.sendRequest(method, params, mapResponse, options);
  }
  /**
   * Sends a notification over the connection.
   */
  sendNotification(method, params) {
    return this.connection.sendNotification(method, params);
  }
  /**
   * Sends a protocol-level request cancellation notification.
   */
  sendCancelRequest(requestId) {
    return this.connection.sendCancelRequest(requestId);
  }
  /**
   * Registers a handler that can be disposed independently.
   */
  addDynamicHandler(handler) {
    return this.connection.addDynamicHandler(handler);
  }
  /**
   * AbortSignal that aborts when the connection closes.
   *
   * Unless `close()` closed the connection, notifications received before it
   * closed can still reach their handlers after the signal aborts.
   */
  get signal() {
    return this.connection.signal;
  }
  /**
   * Promise that resolves when the connection closes.
   *
   * Unless `close()` closed the connection, notifications received before it
   * closed can still reach their handlers after this resolves.
   */
  get closed() {
    return this.connection.closed;
  }
};
var Connection = class {
  pendingResponses = /* @__PURE__ */ new Map();
  incomingRequests = /* @__PURE__ */ new Map();
  nextRequestId = 0;
  staticHandlers = [];
  dynamicHandlers = /* @__PURE__ */ new Set();
  fallbackHandlers = [];
  stream;
  writeQueue = Promise.resolve();
  abortController = new AbortController();
  closedPromise;
  retryQueue = [];
  context = new ConnectionContext(this);
  receiveReader;
  // Whether `close()` closed the connection. Otherwise the peer ended its
  // stream, or reading or writing failed, and the notifications received
  // before then are still dispatched: the peer sent them before it went away.
  closedLocally = false;
  constructor(requestHandlerOrStream, notificationHandlerOrHandlers, streamOrOptions, options) {
    if (typeof requestHandlerOrStream === "function") {
      const requestHandler = requestHandlerOrStream;
      const notificationHandler = notificationHandlerOrHandlers;
      const stream2 = streamOrOptions;
      this.initialize(stream2, [
        ...options?.handlers ?? [],
        this.legacyHandler(requestHandler, notificationHandler)
      ], options);
      return;
    }
    const stream = requestHandlerOrStream;
    const handlers2 = notificationHandlerOrHandlers;
    const connectionOptions = streamOrOptions;
    this.initialize(stream, [...connectionOptions?.handlers ?? [], ...handlers2], connectionOptions);
  }
  /**
   * Creates a builder for configuring a handler-based connection.
   */
  static builder() {
    return new ConnectionBuilder();
  }
  /**
   * Runs an operation while the connection is open, then closes the connection.
   *
   * If the stream closes before `op` settles, the returned promise rejects with
   * the connection close reason.
   */
  runUntil(op) {
    let opSettled = false;
    const opPromise = Promise.resolve().then(() => op(this.context)).finally(() => {
      opSettled = true;
    });
    const closedPromise = this.closed.then(() => {
      if (opSettled) {
        return new Promise(() => {
        });
      }
      throw this.closedReason();
    });
    return Promise.race([opPromise, closedPromise]).finally(() => {
      opSettled = true;
      this.close();
    });
  }
  /**
   * Adds a handler after the connection has started.
   *
   * Any messages queued with `Handled.no(message, true)` are retried after the
   * handler is added.
   */
  addDynamicHandler(handler) {
    this.dynamicHandlers.add(handler);
    if (this.retryQueue.length > 0) {
      for (const message of this.retryQueue.splice(0)) {
        void this.processIncomingMessage(message).catch((error2) => this.shutdown(error2));
      }
    }
    return new HandlerRegistration(() => {
      this.dynamicHandlers.delete(handler);
    });
  }
  /**
   * AbortSignal that aborts when the connection closes.
   *
   * Unless `close()` closed the connection, notifications received before it
   * closed can still reach their handlers after the signal aborts.
   */
  get signal() {
    return this.abortController.signal;
  }
  /**
   * Promise that resolves when the connection closes.
   *
   * Unless `close()` closed the connection, notifications received before it
   * closed can still reach their handlers after this resolves.
   */
  get closed() {
    return this.closedPromise;
  }
  /** @internal */
  getContext() {
    return this.context;
  }
  /**
   * Sends a JSON-RPC request.
   *
   * `mapResponse` can convert the raw result before the returned promise
   * resolves.
   */
  sendRequest(method, params, mapResponse, options = {}) {
    if (this.abortController.signal.aborted) {
      return rejectedPromise(this.closedReason());
    }
    const request = this.prepareRequest(method, params, mapResponse, options);
    const requestSent = this.sendMessage(request.message);
    void requestSent.catch(() => {
    });
    if (options.cancellationSignal?.aborted) {
      request.cancel();
    }
    return request.response;
  }
  /**
   * Sends a protocol-level request cancellation notification.
   */
  sendCancelRequest(requestId) {
    return this.sendNotification(CANCEL_REQUEST_METHOD, { requestId });
  }
  /**
   * Sends a JSON-RPC notification.
   */
  sendNotification(method, params) {
    if (this.abortController.signal.aborted) {
      return rejectedPromise(this.closedReason());
    }
    return this.sendMessage({ jsonrpc: "2.0", method, params });
  }
  prepareRequest(method, params, mapResponse, options = {}) {
    const id = this.nextRequestId++;
    let cancel2 = () => {
    };
    const response = new Promise((resolve, reject) => {
      const pendingResponse = {
        resolve: (value) => {
          try {
            resolve(mapResponse ? mapResponse(value) : value);
          } catch (error2) {
            reject(error2);
          }
        },
        reject
      };
      cancel2 = () => {
        if (pendingResponse.cancellationSent) {
          return;
        }
        pendingResponse.cancellationSent = true;
        pendingResponse.cleanup?.();
        void this.sendCancelRequest(id).catch(() => {
        });
        if (options.stopWaitingOnCancel) {
          pendingResponse.abandoned = true;
          reject(requestCancelledError(options.cancellationSignal?.reason));
        }
      };
      options.cancellationSignal?.addEventListener("abort", cancel2, {
        once: true
      });
      pendingResponse.cleanup = () => {
        options.cancellationSignal?.removeEventListener("abort", cancel2);
      };
      this.pendingResponses.set(id, pendingResponse);
    });
    response.catch(() => {
    });
    return {
      message: { jsonrpc: "2.0", id, method, params },
      response,
      cancel: () => cancel2()
    };
  }
  /**
   * Closes the connection and rejects pending requests. Messages received but
   * not yet dispatched are dropped. Does nothing once the connection is closed.
   */
  close(error2) {
    if (this.abortController.signal.aborted) {
      return;
    }
    this.closedLocally = true;
    this.shutdown(error2);
  }
  /**
   * Closes the connection because its peer closed, as when the peer ends its
   * stream: notifications already received are still dispatched.
   *
   * @internal
   */
  closeFromPeer(error2) {
    this.shutdown(error2);
  }
  shutdown(error2) {
    if (this.abortController.signal.aborted) {
      return;
    }
    const closeError = error2 ?? new Error("ACP connection closed");
    this.abortController.abort(closeError);
    for (const pendingResponse of this.pendingResponses.values()) {
      pendingResponse.cleanup?.();
      pendingResponse.reject(closeError);
    }
    this.pendingResponses.clear();
    for (const controller of this.incomingRequests.values()) {
      controller.abort(closeError);
    }
    this.incomingRequests.clear();
    void this.receiveReader?.cancel(closeError).catch(() => {
    });
  }
  initialize(stream, handlers2, options) {
    this.stream = stream;
    this.staticHandlers = handlers2;
    this.fallbackHandlers = [...options?.fallbackHandlers ?? []];
    this.closedPromise = new Promise((resolve) => {
      this.abortController.signal.addEventListener("abort", () => resolve());
    });
    void nextTask();
    void this.receive();
  }
  legacyHandler(requestHandler, notificationHandler) {
    return {
      handleMessage: async (message, cx) => {
        if (message.kind === "request") {
          const result2 = await requestHandler(message.method, message.params, cx);
          await message.responder.respond(result2);
        } else {
          await notificationHandler(message.method, message.params, cx);
        }
        return Handled.yes();
      }
    };
  }
  async receive() {
    let closeError = void 0;
    try {
      const reader = this.stream.readable.getReader();
      this.receiveReader = reader;
      try {
        while (!this.abortController.signal.aborted) {
          const { value: message, done } = await reader.read();
          if (this.abortController.signal.aborted) {
            break;
          }
          if (done) {
            break;
          }
          this.receiveUnvalidatedMessage(message);
          await nextTask();
        }
      } finally {
        if (this.receiveReader === reader) {
          this.receiveReader = void 0;
        }
        reader.releaseLock();
      }
    } catch (error2) {
      closeError = error2;
    } finally {
      this.shutdown(closeError);
    }
  }
  receiveUnvalidatedMessage(message) {
    if (Array.isArray(message)) {
      void this.sendMessage(protocolErrorResponse(RequestError.invalidRequest(void 0, "JSON-RPC batches are not supported"))).catch(() => {
      });
      return;
    }
    if (!isRequestMessage(message) && !isNotificationMessage(message) && !isResponseShapedMessage(message)) {
      void this.sendMessage(protocolErrorResponse(RequestError.invalidRequest(message))).catch(() => {
      });
      return;
    }
    this.receiveMessage(message);
  }
  receiveMessage(message) {
    if (this.abortController.signal.aborted) {
      return Promise.resolve();
    }
    if (!isRecord(message)) {
      console.error("Invalid message", describeInvalidMessage(message));
      return Promise.resolve();
    }
    if ("method" in message) {
      if (!("id" in message)) {
        this.handleProtocolNotification(message);
      }
      return this.processIncomingMessage(this.toIncomingMessage(message)).catch((error2) => this.shutdown(error2));
    } else if ("id" in message) {
      this.handleResponse(message);
    } else {
      console.error("Invalid message", describeInvalidMessage(message));
    }
    return Promise.resolve();
  }
  // Once the connection is closed, a request can no longer be answered, so
  // only notifications are still dispatched, unless `close()` closed it.
  dispatchStopped(message) {
    return this.abortController.signal.aborted && (this.closedLocally || message.kind === "request");
  }
  async processIncomingMessage(message) {
    if (this.dispatchStopped(message)) {
      return;
    }
    let current = message;
    let retry = false;
    try {
      for (const handler of [
        ...this.staticHandlers,
        ...this.dynamicHandlers.values(),
        ...this.fallbackHandlers
      ]) {
        if (this.dispatchStopped(current)) {
          return;
        }
        const result2 = await handler.handleMessage(current, this.context) ?? {
          handled: true
        };
        if (result2.handled) {
          return;
        }
        current = result2.message ?? current;
        retry = retry || Boolean(result2.retry);
      }
      if (retry) {
        this.retryQueue.push(current);
      } else if (current.kind === "request") {
        await current.responder.respondWithError(RequestError.methodNotFound(current.method));
      }
    } catch (error2) {
      if (this.dispatchStopped(current)) {
        return;
      }
      if (current.kind === "request" && !current.responder.responded) {
        await current.responder.respondWithResult(errorToRequestResult(error2, current.responder.signal));
      } else {
        const response = errorToResult(error2);
        if ("error" in response) {
          console.error("Error handling notification", {
            method: message.method,
            code: response.error.code,
            message: response.error.message
          });
        }
      }
    }
  }
  toIncomingMessage(message) {
    if ("id" in message) {
      const abortController = new AbortController();
      this.incomingRequests.set(message.id, abortController);
      const finishRequest = () => {
        if (this.incomingRequests.get(message.id) === abortController) {
          this.incomingRequests.delete(message.id);
        }
      };
      const responder = new RequestResponder(message.id, (result2) => {
        const response = {
          jsonrpc: "2.0",
          id: nullIdResponders.has(responder) ? null : message.id,
          ...result2
        };
        return this.sendMessage(response);
      }, abortController.signal, finishRequest);
      return {
        kind: "request",
        method: message.method,
        params: message.params,
        raw: message,
        signal: abortController.signal,
        responder
      };
    }
    return {
      kind: "notification",
      method: message.method,
      params: message.params,
      raw: message
    };
  }
  handleResponse(response) {
    const pendingResponse = this.pendingResponses.get(response.id);
    if (pendingResponse) {
      this.pendingResponses.delete(response.id);
      pendingResponse.cleanup?.();
      if (pendingResponse.abandoned) {
        return;
      }
      if (!isResponseMessage(response)) {
        pendingResponse.reject(RequestError.invalidRequest(response));
      } else if ("result" in response) {
        pendingResponse.resolve(response.result);
      } else {
        const { code, message, data } = response.error;
        pendingResponse.reject(new RequestError(code, message, data));
      }
    } else {
      console.error("Got response to unknown request", response.id);
    }
  }
  handleProtocolNotification(message) {
    if (message.method !== CANCEL_REQUEST_METHOD) {
      return;
    }
    const requestId = cancelRequestId(message.params);
    if (requestId === void 0) {
      return;
    }
    const controller = this.incomingRequests.get(requestId);
    if (!controller || controller.signal.aborted) {
      return;
    }
    controller.abort(RequestError.requestCancelled({ requestId }));
  }
  closedReason() {
    return this.abortController.signal.reason ?? new Error("ACP connection closed");
  }
  async sendMessage(message) {
    if (this.abortController.signal.aborted) {
      return rejectedPromise(this.closedReason());
    }
    this.writeQueue = this.writeQueue.then(async () => {
      if (this.abortController.signal.aborted) {
        throw this.closedReason();
      }
      const writer = this.stream.writable.getWriter();
      try {
        await writer.write(message);
      } finally {
        writer.releaseLock();
      }
    }).catch((error2) => {
      this.shutdown(error2);
      throw error2;
    });
    return this.writeQueue;
  }
};
var ConnectionBuilder = class {
  handlers = [];
  fallbackHandlers = [];
  connectionName;
  /**
   * Sets a diagnostic name used by handlers created from this builder.
   */
  name(name) {
    this.connectionName = name;
    return this;
  }
  /**
   * Adds a raw JSON-RPC handler to the handler chain.
   */
  withHandler(handler) {
    this.handlers.push(handler);
    return this;
  }
  /**
   * Adds a fallback after static and dynamic handlers. Each connection snapshots
   * this registration alongside the builder's other handlers.
   */
  withFallbackHandler(handler) {
    this.fallbackHandlers.push(handler);
    return this;
  }
  /**
   * Adds a handler that can inspect every incoming request or notification.
   *
   * Observer callbacks that return void pass the message through to later
   * handlers. Return `Handled.yes()` to stop dispatch explicitly.
   */
  onReceiveMessage(handler) {
    return this.withHandler({
      handleMessage: async (message, cx) => await handler(message, cx) ?? Handled.no(message),
      describe: () => this.connectionName ?? "onReceiveMessage"
    });
  }
  /**
   * Adds a typed request handler for one method.
   */
  onReceiveRequest(method, parse3, handler) {
    return this.withHandler({
      handleMessage: async (message, cx) => {
        if (message.kind !== "request" || message.method !== method) {
          return Handled.no(message);
        }
        const request = parse3(message.params);
        return await handler(request, message.responder, cx) ?? Handled.yes();
      },
      describe: () => `${this.connectionName ?? "request"}:${method}`
    });
  }
  /**
   * Adds a typed notification handler for one method.
   */
  onReceiveNotification(method, parse3, handler) {
    return this.withHandler({
      handleMessage: async (message, cx) => {
        if (message.kind !== "notification" || message.method !== method) {
          return Handled.no(message);
        }
        const notification = parse3(message.params);
        return await handler(notification, cx) ?? Handled.yes();
      },
      describe: () => `${this.connectionName ?? "notification"}:${method}`
    });
  }
  /**
   * Connects the configured handlers to a stream.
   */
  connect(stream, options) {
    return new Connection(stream, this.handlers, {
      ...options,
      fallbackHandlers: [
        ...options?.fallbackHandlers ?? [],
        ...this.fallbackHandlers
      ]
    });
  }
  /**
   * Connects to a stream for the lifetime of `op`, then closes the connection.
   */
  connectWith(stream, op, options) {
    return this.connect(stream, options).runUntil(op);
  }
};
var RequestError = class _RequestError extends Error {
  code;
  /**
   * Additional JSON-RPC error data.
   */
  data;
  constructor(code, message, data) {
    super(message);
    this.code = code;
    this.name = "RequestError";
    this.data = data;
  }
  /**
   * Invalid JSON was received by the server. An error occurred on the server while parsing the JSON text.
   */
  static parseError(data, additionalMessage) {
    return new _RequestError(-32700, `Parse error${additionalMessage ? `: ${additionalMessage}` : ""}`, data);
  }
  /**
   * The JSON sent is not a valid Request object.
   */
  static invalidRequest(data, additionalMessage) {
    return new _RequestError(-32600, `Invalid request${additionalMessage ? `: ${additionalMessage}` : ""}`, data);
  }
  /**
   * The method does not exist / is not available.
   */
  static methodNotFound(method) {
    return new _RequestError(-32601, `"Method not found": ${method}`, {
      method
    });
  }
  /**
   * Invalid method parameter(s).
   */
  static invalidParams(data, additionalMessage) {
    return new _RequestError(-32602, `Invalid params${additionalMessage ? `: ${additionalMessage}` : ""}`, data);
  }
  /**
   * Internal JSON-RPC error.
   */
  static internalError(data, additionalMessage) {
    return new _RequestError(-32603, `Internal error${additionalMessage ? `: ${additionalMessage}` : ""}`, data);
  }
  /**
   * Execution of the request was aborted.
   */
  static requestCancelled(data, additionalMessage) {
    return new _RequestError(-32800, `Request cancelled${additionalMessage ? `: ${additionalMessage}` : ""}`, data);
  }
  /**
   * Authentication required.
   */
  static authRequired(data, additionalMessage) {
    return new _RequestError(-32e3, `Authentication required${additionalMessage ? `: ${additionalMessage}` : ""}`, data);
  }
  /**
   * A referenced resource, such as a session or file, does not exist.
   *
   * For an unknown or inactive session, prefer
   * {@link RequestError.sessionNotFound}, which sets `data.sessionId` as the
   * protocol expects.
   */
  static resourceNotFound(uri) {
    return new _RequestError(-32002, `Resource not found${uri ? `: ${uri}` : ""}`, uri && { uri });
  }
  /**
   * The session named by a session-scoped request does not exist or is not
   * active on this connection.
   *
   * Produces a `-32002` (Resource not found) error with `data.sessionId` set
   * to the requested session ID.
   */
  static sessionNotFound(sessionId) {
    return new _RequestError(-32002, "Resource not found", {
      sessionId
    });
  }
  /**
   * No supported protocol version is at or below the requested version.
   *
   * Produces a `-32022` error whose data lists the `requested` version and the
   * `supported` versions.
   */
  static unsupportedProtocolVersion(requested2, supported) {
    return new _RequestError(-32022, "Unsupported protocol version", {
      requested: requested2,
      supported: [...supported]
    });
  }
  /**
   * Converts this error to a JSON-RPC result object.
   */
  toResult() {
    return {
      error: {
        code: this.code,
        message: this.message,
        data: this.data
      }
    };
  }
  /**
   * Converts this error to a JSON-RPC error response payload.
   */
  toErrorResponse() {
    return {
      code: this.code,
      message: this.message,
      data: this.data
    };
  }
};
function protocolErrorResponse(error2) {
  return {
    jsonrpc: "2.0",
    id: null,
    error: error2.toErrorResponse()
  };
}

// node_modules/.pnpm/@agentclientprotocol+sdk@2.15.0_zod@4.6.7/node_modules/@agentclientprotocol/sdk/dist/core/stream-limits.js
var DEFAULT_MAX_MESSAGE_BYTES = 32 * 1024 * 1024;
var MessageTooLargeError = class extends Error {
  maxMessageBytes;
  constructor(maxMessageBytes) {
    super(`Incoming ACP data exceeds the configured ${maxMessageBytes} byte limit`);
    this.maxMessageBytes = maxMessageBytes;
    this.name = "MessageTooLargeError";
  }
};
function resolveMaxMessageBytes(value) {
  const maxMessageBytes = value ?? DEFAULT_MAX_MESSAGE_BYTES;
  if (!Number.isSafeInteger(maxMessageBytes) || maxMessageBytes <= 0) {
    throw new RangeError("maxMessageBytes must be a positive safe integer");
  }
  return maxMessageBytes;
}
var MessageBuffer = class {
  #buffer = new Uint8Array(0);
  #length = 0;
  #maxMessageBytes;
  constructor(maxMessageBytes) {
    this.#maxMessageBytes = resolveMaxMessageBytes(maxMessageBytes);
  }
  get byteLength() {
    return this.#length;
  }
  get lastByte() {
    return this.#buffer[this.#length - 1];
  }
  #checkAppend(byteLength) {
    if (byteLength > this.#maxMessageBytes - this.#length) {
      this.clear();
      throw new MessageTooLargeError(this.#maxMessageBytes);
    }
  }
  append(bytes) {
    this.#checkAppend(bytes.byteLength);
    const length = this.#length + bytes.byteLength;
    if (length > this.#buffer.byteLength) {
      const capacity = Math.min(this.#maxMessageBytes, Math.max(length, this.#buffer.byteLength * 2, 1024));
      const buffer = new Uint8Array(capacity);
      buffer.set(this.#buffer.subarray(0, this.#length));
      this.#buffer = buffer;
    }
    this.#buffer.set(bytes, this.#length);
    this.#length = length;
  }
  take() {
    const bytes = this.#buffer.subarray(0, this.#length);
    this.clear();
    return bytes;
  }
  clear() {
    this.#buffer = new Uint8Array(0);
    this.#length = 0;
  }
};

// node_modules/.pnpm/@agentclientprotocol+sdk@2.15.0_zod@4.6.7/node_modules/@agentclientprotocol/sdk/dist/core/line-buffer.js
var newline = 10;
var carriageReturn = 13;
var LineBuffer = class {
  /** Bytes of the current (incomplete) line, carried across chunks. */
  #pending;
  #maxMessageBytes;
  #splitOnCarriageReturn;
  /** Whether the last line ended at a CR whose LF may start the next chunk. */
  #afterCarriageReturn = false;
  constructor(maxMessageBytes, { splitOnCarriageReturn = false } = {}) {
    this.#maxMessageBytes = resolveMaxMessageBytes(maxMessageBytes);
    this.#pending = new MessageBuffer(Math.min(Number.MAX_SAFE_INTEGER, this.#maxMessageBytes + 1));
    this.#splitOnCarriageReturn = splitOnCarriageReturn;
  }
  /**
   * Consumes a chunk, yielding each complete line without its line ending.
   */
  *push(chunk) {
    let start = 0;
    if (this.#afterCarriageReturn && chunk.byteLength > 0) {
      this.#afterCarriageReturn = false;
      if (chunk[0] === newline) {
        start = 1;
      }
    }
    let newlineIndex = chunk.indexOf(newline, start);
    let carriageReturnIndex = this.#splitOnCarriageReturn ? chunk.indexOf(carriageReturn, start) : -1;
    while (newlineIndex !== -1 || carriageReturnIndex !== -1) {
      if (carriageReturnIndex === -1 || newlineIndex !== -1 && newlineIndex < carriageReturnIndex) {
        yield this.#takeLine(chunk.subarray(start, newlineIndex));
        start = newlineIndex + 1;
        newlineIndex = chunk.indexOf(newline, start);
      } else {
        yield this.#takeLine(chunk.subarray(start, carriageReturnIndex));
        start = carriageReturnIndex + 1;
        if (start === chunk.byteLength) {
          this.#afterCarriageReturn = true;
        } else if (chunk[start] === newline) {
          start++;
          newlineIndex = chunk.indexOf(newline, start);
        }
        carriageReturnIndex = chunk.indexOf(carriageReturn, start);
      }
    }
    if (start < chunk.byteLength) {
      const tail = chunk.subarray(start);
      this.#checkLine(tail);
      this.#pending.append(tail);
    }
  }
  /**
   * Returns the trailing unterminated line and resets the buffer, or
   * undefined if no bytes are buffered.
   */
  flush() {
    this.#afterCarriageReturn = false;
    if (this.#pending.byteLength === 0) {
      return void 0;
    }
    return stripCarriageReturn(this.#pending.take());
  }
  clear() {
    this.#afterCarriageReturn = false;
    this.#pending.clear();
  }
  #takeLine(tail) {
    this.#checkLine(tail);
    if (this.#pending.byteLength === 0) {
      return stripCarriageReturn(tail);
    }
    this.#pending.append(tail);
    return stripCarriageReturn(this.#pending.take());
  }
  #checkLine(tail) {
    const lastByte = tail.byteLength > 0 ? tail[tail.byteLength - 1] : this.#pending.lastByte;
    const byteLength = this.#pending.byteLength + tail.byteLength - (lastByte === carriageReturn ? 1 : 0);
    if (byteLength > this.#maxMessageBytes) {
      this.clear();
      throw new MessageTooLargeError(this.#maxMessageBytes);
    }
  }
};
function stripCarriageReturn(line) {
  return line[line.byteLength - 1] === carriageReturn ? line.subarray(0, -1) : line;
}

// node_modules/.pnpm/@agentclientprotocol+sdk@2.15.0_zod@4.6.7/node_modules/@agentclientprotocol/sdk/dist/core/stream.js
function failureAfterQueued() {
  let waiting;
  return {
    fail(controller, error2) {
      if (waiting) {
        return;
      }
      if ((controller.desiredSize ?? 1) > 0) {
        controller.error(error2);
      } else {
        waiting = { error: error2 };
      }
    },
    pull(controller) {
      if (waiting) {
        controller.error(waiting.error);
      }
    }
  };
}
function ndJsonStream(output, input, options = {}) {
  const maxMessageBytes = resolveMaxMessageBytes(options.maxMessageBytes);
  const textEncoder = new TextEncoder();
  const textDecoder = new TextDecoder();
  let cancelled = false;
  let inputReader;
  let outputWrite = Promise.resolve();
  const failure2 = failureAfterQueued();
  const writeJson = (message) => {
    const content = JSON.stringify(message) + "\n";
    const write = outputWrite.then(async () => {
      const writer = output.getWriter();
      try {
        await writer.write(textEncoder.encode(content));
      } finally {
        writer.releaseLock();
      }
    });
    outputWrite = write.catch(() => {
    });
    return write;
  };
  const readable = new ReadableStream({
    async start(controller) {
      const lines = new LineBuffer(maxMessageBytes);
      const enqueueLine = async (lineBytes) => {
        const trimmedLine = textDecoder.decode(lineBytes).trim();
        if (!trimmedLine) {
          return;
        }
        let message;
        try {
          message = JSON.parse(trimmedLine);
        } catch {
          await writeJson(protocolErrorResponse(RequestError.parseError()));
          return;
        }
        if (Array.isArray(message)) {
          await writeJson(protocolErrorResponse(RequestError.invalidRequest(void 0, "JSON-RPC batches are not supported")));
        } else if (isRecord(message)) {
          controller.enqueue(message);
        } else {
          await writeJson(protocolErrorResponse(RequestError.invalidRequest(message)));
        }
      };
      const reader = input.getReader();
      inputReader = reader;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (cancelled) {
            return;
          }
          if (done) {
            break;
          }
          if (!value) {
            continue;
          }
          for (const line of lines.push(value)) {
            await enqueueLine(line);
            if (cancelled) {
              return;
            }
          }
        }
        if (cancelled) {
          return;
        }
        const lastLine = lines.flush();
        if (lastLine) {
          await enqueueLine(lastLine);
        }
      } catch (err) {
        if (cancelled) {
          return;
        }
        failure2.fail(controller, err);
        void reader.cancel(err).catch(() => {
        });
        return;
      } finally {
        lines.clear();
        if (inputReader === reader) {
          inputReader = void 0;
        }
        reader.releaseLock();
      }
      if (cancelled) {
        return;
      }
      controller.close();
    },
    pull(controller) {
      failure2.pull(controller);
    },
    cancel(reason2) {
      cancelled = true;
      return inputReader?.cancel(reason2);
    }
  });
  const writable = new WritableStream({
    write(message) {
      return writeJson(message);
    }
  });
  return { readable, writable };
}

// node_modules/.pnpm/@agentclientprotocol+sdk@2.15.0_zod@4.6.7/node_modules/@agentclientprotocol/sdk/dist/v1/unstable/schema/index.js
var AGENT_METHODS = {
  initialize: "initialize",
  authenticate: "authenticate",
  providers_list: "providers/list",
  providers_set: "providers/set",
  providers_disable: "providers/disable",
  session_new: "session/new",
  session_load: "session/load",
  session_set_mode: "session/set_mode",
  session_set_config_option: "session/set_config_option",
  session_prompt: "session/prompt",
  session_cancel: "session/cancel",
  mcp_message: "mcp/message",
  session_list: "session/list",
  session_delete: "session/delete",
  session_fork: "session/fork",
  session_rewind: "session/rewind",
  session_archive: "session/archive",
  session_unarchive: "session/unarchive",
  session_status: "session/status",
  session_options: "session/options",
  session_set_title: "session/set_title",
  session_resume: "session/resume",
  session_close: "session/close",
  logout: "logout",
  auth_status: "auth/status",
  quota_status: "quota/status"
};
var CLIENT_METHODS = {
  session_request_permission: "session/request_permission",
  session_update: "session/update",
  fs_write_text_file: "fs/write_text_file",
  fs_read_text_file: "fs/read_text_file",
  terminal_create: "terminal/create",
  terminal_output: "terminal/output",
  terminal_release: "terminal/release",
  terminal_wait_for_exit: "terminal/wait_for_exit",
  terminal_kill: "terminal/kill",
  mcp_message: "mcp/message",
  elicitation_create: "elicitation/create",
  elicitation_complete: "elicitation/complete",
  auth_status_update: "auth/status_update",
  quota_status_update: "quota/status_update"
};
var PROTOCOL_METHODS = {
  cancel_request: "$/cancel_request"
};
var PROTOCOL_VERSION = 1;

// node_modules/.pnpm/zod@4.6.7/node_modules/zod/v4/core/util.js
var util_exports = {};
__export(util_exports, {
  BIGINT_FORMAT_RANGES: () => BIGINT_FORMAT_RANGES,
  CONSTANT_CATCH: () => CONSTANT_CATCH,
  Class: () => Class,
  NUMBER_FORMAT_RANGES: () => NUMBER_FORMAT_RANGES,
  aborted: () => aborted,
  allowsEval: () => allowsEval,
  assert: () => assert,
  assertEqual: () => assertEqual,
  assertIs: () => assertIs,
  assertNever: () => assertNever,
  assertNotEqual: () => assertNotEqual,
  assignProp: () => assignProp,
  attachSchema: () => attachSchema,
  base64ToUint8Array: () => base64ToUint8Array,
  base64urlToUint8Array: () => base64urlToUint8Array,
  cached: () => cached,
  captureStackTrace: () => captureStackTrace,
  cleanEnum: () => cleanEnum,
  cleanRegex: () => cleanRegex,
  clone: () => clone,
  cloneDef: () => cloneDef,
  codePointLength: () => codePointLength,
  constantCatch: () => constantCatch,
  createTransparentProxy: () => createTransparentProxy,
  defineLazy: () => defineLazy,
  defineLazyInternal: () => defineLazyInternal,
  derived: () => derived,
  esc: () => esc,
  escapeRegex: () => escapeRegex,
  explicitlyAborted: () => explicitlyAborted,
  extend: () => extend,
  finalizeIssue: () => finalizeIssue,
  floatSafeRemainder: () => floatSafeRemainder,
  getElementAtPath: () => getElementAtPath,
  getEnumValues: () => getEnumValues,
  getLengthableOrigin: () => getLengthableOrigin,
  getParsedType: () => getParsedType,
  getSizableOrigin: () => getSizableOrigin,
  hexToUint8Array: () => hexToUint8Array,
  hide: () => hide,
  installLazyProp: () => installLazyProp,
  isObject: () => isObject,
  isPlainObject: () => isPlainObject,
  issue: () => issue,
  joinValues: () => joinValues,
  jsonStringifyReplacer: () => jsonStringifyReplacer,
  members: () => members,
  merge: () => merge,
  mergeDefs: () => mergeDefs,
  normalizeParams: () => normalizeParams,
  nullish: () => nullish,
  numKeys: () => numKeys,
  objectClone: () => objectClone,
  omit: () => omit,
  optionalKeys: () => optionalKeys,
  own: () => own,
  parsedType: () => parsedType,
  partial: () => partial,
  pick: () => pick,
  prefixIssues: () => prefixIssues,
  primitiveTypes: () => primitiveTypes,
  promiseAllObject: () => promiseAllObject,
  propertyKeyTypes: () => propertyKeyTypes,
  randomString: () => randomString,
  rawShape: () => rawShape,
  required: () => required,
  safeExtend: () => safeExtend,
  shallowClone: () => shallowClone,
  sizeCaps: () => sizeCaps,
  slugify: () => slugify,
  stringifyPrimitive: () => stringifyPrimitive,
  toZod: () => toZod,
  uint8ArrayToBase64: () => uint8ArrayToBase64,
  uint8ArrayToBase64url: () => uint8ArrayToBase64url,
  uint8ArrayToHex: () => uint8ArrayToHex,
  unwrapMessage: () => unwrapMessage
});
function assertEqual(val) {
  return val;
}
function assertNotEqual(val) {
  return val;
}
function toZod() {
  return (schema) => schema;
}
function assertIs(_arg) {
}
function assertNever(_x) {
  throw new Error("Unexpected value in exhaustive check");
}
function assert(_) {
}
function getEnumValues(entries) {
  const numericValues = Object.values(entries).filter((v) => typeof v === "number");
  const values = Object.entries(entries).filter(([k, _]) => numericValues.indexOf(+k) === -1).map(([_, v]) => v);
  return values;
}
function joinValues(array2, separator = "|") {
  return array2.map((val) => stringifyPrimitive(val)).join(separator);
}
function jsonStringifyReplacer(_, value) {
  if (typeof value === "bigint")
    return value.toString();
  return value;
}
var Cached = class {
  constructor(getter) {
    this._getter = getter;
    this._value = void 0;
  }
  get value() {
    const getter = this._getter;
    if (getter !== void 0) {
      this._value = getter();
      this._getter = void 0;
    }
    return this._value;
  }
};
function cached(getter) {
  return new Cached(getter);
}
function nullish(input) {
  return input === null || input === void 0;
}
function cleanRegex(source) {
  const start = source.startsWith("^") ? 1 : 0;
  const end2 = source.endsWith("$") ? source.length - 1 : source.length;
  return source.slice(start, end2);
}
function floatSafeRemainder(val, step) {
  const ratio = val / step;
  const roundedRatio = Math.round(ratio);
  const tolerance = 4 * Number.EPSILON * Math.max(Math.abs(ratio), 1);
  if (Math.abs(ratio - roundedRatio) < tolerance)
    return 0;
  return ratio - roundedRatio;
}
var EVALUATING = /* @__PURE__ */ Symbol("evaluating");
function defineLazy(object2, key, getter) {
  let value = void 0;
  Object.defineProperty(object2, key, {
    get() {
      if (value === EVALUATING) {
        return void 0;
      }
      if (value === void 0) {
        value = EVALUATING;
        value = getter();
      }
      return value;
    },
    set(v) {
      Object.defineProperty(object2, key, {
        value: v
        // configurable: true,
      });
    },
    configurable: true
  });
}
function objectClone(obj) {
  return Object.create(Object.getPrototypeOf(obj), Object.getOwnPropertyDescriptors(obj));
}
function assignProp(target, prop, value) {
  Object.defineProperty(target, prop, {
    value,
    writable: true,
    enumerable: true,
    configurable: true
  });
}
function rawShape(def) {
  const desc = Object.getOwnPropertyDescriptor(def, "shape");
  return desc?.get ? desc.get.raw : desc?.value;
}
function sourceShape(schema) {
  return rawShape(schema._zod.def) ?? schema._zod.def.shape;
}
function deferProp(target, key, getter) {
  Object.defineProperty(target, key, {
    get() {
      const value = getter();
      assignProp(this, key, value);
      return value;
    },
    enumerable: true,
    configurable: true
  });
}
function putProp(target, key, value) {
  if (key in target)
    assignProp(target, key, value);
  else
    target[key] = value;
}
function mirrorShape(target, source, keys, wrap) {
  const raw = sourceShape(source);
  for (const key of keys) {
    const desc = Object.getOwnPropertyDescriptor(raw, key);
    if (!desc.enumerable)
      continue;
    if (desc.get) {
      deferProp(target, key, () => {
        const value = source._zod.def.shape[key];
        return wrap ? wrap(value, key) : value;
      });
    } else
      putProp(target, key, wrap ? wrap(desc.value, key) : desc.value);
  }
}
function mirrorProps(target, source) {
  for (const key of Reflect.ownKeys(source)) {
    const desc = Object.getOwnPropertyDescriptor(source, key);
    if (!desc.enumerable)
      continue;
    if (desc.get)
      deferProp(target, key, () => source[key]);
    else
      putProp(target, key, desc.value);
  }
}
function mergeDefs(...defs) {
  const mergedDescriptors = {};
  for (const def of defs) {
    const descriptors = Object.getOwnPropertyDescriptors(def);
    Object.assign(mergedDescriptors, descriptors);
  }
  return Object.defineProperties({}, mergedDescriptors);
}
function cloneDef(schema) {
  return mergeDefs(schema._zod.def);
}
function getElementAtPath(obj, path3) {
  if (!path3)
    return obj;
  return path3.reduce((acc, key) => acc?.[key], obj);
}
function promiseAllObject(promisesObj) {
  const keys = Object.keys(promisesObj);
  const promises = keys.map((key) => promisesObj[key]);
  return Promise.all(promises).then((results) => {
    const resolvedObj = {};
    for (let i = 0; i < keys.length; i++) {
      resolvedObj[keys[i]] = results[i];
    }
    return resolvedObj;
  });
}
function randomString(length = 10) {
  const chars = "abcdefghijklmnopqrstuvwxyz";
  let str = "";
  for (let i = 0; i < length; i++) {
    str += chars[Math.floor(Math.random() * chars.length)];
  }
  return str;
}
function esc(str) {
  return JSON.stringify(str);
}
function slugify(input) {
  return input.toLowerCase().trim().replace(/[^\w\s-]/g, "").replace(/[\s_-]+/g, "-").replace(/^-+|-+$/g, "");
}
var captureStackTrace = "captureStackTrace" in Error ? Error.captureStackTrace : (..._args) => {
};
function isObject(data) {
  return typeof data === "object" && data !== null && !Array.isArray(data);
}
var allowsEval = /* @__PURE__ */ cached(() => {
  if (globalConfig.jitless) {
    return false;
  }
  if (typeof navigator !== "undefined" && navigator?.userAgent?.includes("Cloudflare")) {
    return false;
  }
  try {
    const F = Function;
    new F("");
    return true;
  } catch (_) {
    return false;
  }
});
function isPlainObject(o) {
  if (isObject(o) === false)
    return false;
  const ctor = o.constructor;
  if (ctor === void 0)
    return true;
  if (typeof ctor !== "function")
    return true;
  const prot = ctor.prototype;
  if (isObject(prot) === false)
    return false;
  if (Object.prototype.hasOwnProperty.call(prot, "isPrototypeOf") === false) {
    return false;
  }
  return true;
}
function shallowClone(o) {
  if (isPlainObject(o))
    return { ...o };
  if (Array.isArray(o))
    return [...o];
  if (o instanceof Map)
    return new Map(o);
  if (o instanceof Set)
    return new Set(o);
  return o;
}
function numKeys(data) {
  let keyCount = 0;
  for (const key in data) {
    if (Object.prototype.hasOwnProperty.call(data, key)) {
      keyCount++;
    }
  }
  return keyCount;
}
var getParsedType = (data) => {
  const t = typeof data;
  switch (t) {
    case "undefined":
      return "undefined";
    case "string":
      return "string";
    case "number":
      return Number.isNaN(data) ? "nan" : "number";
    case "boolean":
      return "boolean";
    case "function":
      return "function";
    case "bigint":
      return "bigint";
    case "symbol":
      return "symbol";
    case "object":
      if (Array.isArray(data)) {
        return "array";
      }
      if (data === null) {
        return "null";
      }
      if (data.then && typeof data.then === "function" && data.catch && typeof data.catch === "function") {
        return "promise";
      }
      if (typeof Map !== "undefined" && data instanceof Map) {
        return "map";
      }
      if (typeof Set !== "undefined" && data instanceof Set) {
        return "set";
      }
      if (typeof Date !== "undefined" && data instanceof Date) {
        return "date";
      }
      if (typeof File !== "undefined" && data instanceof File) {
        return "file";
      }
      return "object";
    default:
      throw new Error(`Unknown data type: ${t}`);
  }
};
var propertyKeyTypes = /* @__PURE__ */ new Set(["string", "number", "symbol"]);
var primitiveTypes = /* @__PURE__ */ new Set([
  "string",
  "number",
  "bigint",
  "boolean",
  "symbol",
  "undefined"
]);
function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function clone(inst, def, params) {
  const cl = new inst._zod.constr(def ?? inst._zod.def);
  if (!def || params?.parent)
    cl._zod.parent = inst;
  return cl;
}
function normalizeParams(_params) {
  const params = _params;
  if (!params)
    return {};
  if (typeof params === "string")
    return { error: () => params };
  if (params?.message !== void 0) {
    if (params?.error !== void 0)
      throw new Error("Cannot specify both `message` and `error` params");
    params.error = params.message;
  }
  delete params.message;
  if (typeof params.error === "string")
    return { ...params, error: () => params.error };
  return params;
}
function createTransparentProxy(getter) {
  let target;
  return new Proxy({}, {
    get(_, prop, receiver) {
      target ?? (target = getter());
      return Reflect.get(target, prop, receiver);
    },
    set(_, prop, value, receiver) {
      target ?? (target = getter());
      return Reflect.set(target, prop, value, receiver);
    },
    has(_, prop) {
      target ?? (target = getter());
      return Reflect.has(target, prop);
    },
    deleteProperty(_, prop) {
      target ?? (target = getter());
      return Reflect.deleteProperty(target, prop);
    },
    ownKeys(_) {
      target ?? (target = getter());
      return Reflect.ownKeys(target);
    },
    getOwnPropertyDescriptor(_, prop) {
      target ?? (target = getter());
      return Reflect.getOwnPropertyDescriptor(target, prop);
    },
    defineProperty(_, prop, descriptor) {
      target ?? (target = getter());
      return Reflect.defineProperty(target, prop, descriptor);
    }
  });
}
function stringifyPrimitive(value) {
  if (typeof value === "bigint")
    return value.toString() + "n";
  if (typeof value === "string")
    return `"${value}"`;
  return `${value}`;
}
function optionalKeys(shape) {
  return Object.keys(shape).filter((k) => {
    return shape[k]._zod.optin !== void 0 && shape[k]._zod.optout === "optional";
  });
}
var NUMBER_FORMAT_RANGES = /* @__PURE__ */ (() => ({
  safeint: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
  int32: [-2147483648, 2147483647],
  uint32: [0, 4294967295],
  float32: [-34028234663852886e22, 34028234663852886e22],
  float64: [-Number.MAX_VALUE, Number.MAX_VALUE]
}))();
var BIGINT_FORMAT_RANGES = {
  int64: [/* @__PURE__ */ BigInt("-9223372036854775808"), /* @__PURE__ */ BigInt("9223372036854775807")],
  uint64: [/* @__PURE__ */ BigInt(0), /* @__PURE__ */ BigInt("18446744073709551615")]
};
function pick(schema, mask) {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(".pick() cannot be used on object schemas containing refinements");
  }
  const newShape = {};
  mirrorShape(newShape, schema, maskedKeys(schema, mask));
  return clone(schema, mergeDefs(currDef, { shape: newShape, checks: [] }));
}
function maskedKeys(schema, mask) {
  const raw = sourceShape(schema);
  const keys = [];
  for (const key of Reflect.ownKeys(mask)) {
    if (!Object.getOwnPropertyDescriptor(raw, key)?.enumerable) {
      throw new Error(`Unrecognized key: "${String(key)}"`);
    }
    if (mask[key])
      keys.push(key);
  }
  return keys;
}
function omit(schema, mask) {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(".omit() cannot be used on object schemas containing refinements");
  }
  const omitted = new Set(maskedKeys(schema, mask));
  const newShape = {};
  mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)).filter((key) => !omitted.has(key)));
  return clone(schema, mergeDefs(currDef, { shape: newShape, checks: [] }));
}
function extend(schema, shape) {
  if (!isPlainObject(shape)) {
    throw new Error("Invalid input to extend: expected a plain object");
  }
  const checks = schema._zod.def.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    const existingShape = sourceShape(schema);
    for (const key of Reflect.ownKeys(shape)) {
      if (Object.getOwnPropertyDescriptor(existingShape, key) !== void 0) {
        throw new Error("Cannot overwrite keys on object schemas containing refinements. Use `.safeExtend()` instead.");
      }
    }
  }
  return clone(schema, mergeDefs(schema._zod.def, { shape: extended(schema, shape) }));
}
function extended(schema, shape) {
  const newShape = {};
  mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)));
  mirrorProps(newShape, shape);
  return newShape;
}
function safeExtend(schema, shape) {
  if (!isPlainObject(shape)) {
    throw new Error("Invalid input to safeExtend: expected a plain object");
  }
  return clone(schema, mergeDefs(schema._zod.def, { shape: extended(schema, shape) }));
}
function merge(a, b) {
  if (!b?._zod?.def) {
    throw new Error("Invalid input to merge: expected an object schema. To merge a plain shape, use `.extend()`.");
  }
  if (a._zod.def.checks?.length) {
    throw new Error(".merge() cannot be used on object schemas containing refinements. Use .safeExtend() instead.");
  }
  const newShape = {};
  mirrorShape(newShape, a, Reflect.ownKeys(sourceShape(a)));
  mirrorShape(newShape, b, Reflect.ownKeys(sourceShape(b)));
  const def = mergeDefs(a._zod.def, {
    shape: newShape,
    get catchall() {
      return b._zod.def.catchall;
    },
    checks: b._zod.def.checks ?? []
  });
  return clone(a, def);
}
function partial(Class2, schema, mask, name = "partial") {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(`.${name}() cannot be used on object schemas containing refinements`);
  }
  const selected = mask ? new Set(maskedKeys(schema, mask)) : void 0;
  const newShape = {};
  mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)), Class2 && ((value, key) => selected && !selected.has(key) ? value : new Class2({ type: "optional", innerType: value })));
  return clone(schema, mergeDefs(schema._zod.def, { shape: newShape, checks: [] }));
}
function required(Class2, schema, mask) {
  const selected = mask ? new Set(maskedKeys(schema, mask)) : void 0;
  const newShape = {};
  mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)), (value, key) => (
    // overwrite with non-optional
    selected && !selected.has(key) ? value : new Class2({ type: "nonoptional", innerType: value })
  ));
  return clone(schema, mergeDefs(schema._zod.def, { shape: newShape }));
}
function aborted(x, startIndex = 0) {
  if (x.aborted === true)
    return true;
  for (let i = startIndex; i < x.issues.length; i++) {
    if (x.issues[i]?.continue !== true) {
      return true;
    }
  }
  return false;
}
function explicitlyAborted(x, startIndex = 0) {
  if (x.aborted === true)
    return true;
  for (let i = startIndex; i < x.issues.length; i++) {
    if (x.issues[i]?.continue === false) {
      return true;
    }
  }
  return false;
}
function prefixIssues(path3, issues) {
  return issues.map((iss) => {
    var _a3;
    (_a3 = iss).path ?? (_a3.path = []);
    iss.path.unshift(path3);
    return iss;
  });
}
function unwrapMessage(message) {
  return typeof message === "string" ? message : message?.message;
}
function sizeCaps(defChecks) {
  const caps = [];
  for (const ch of defChecks ?? []) {
    const d = ch._zod.def;
    if (!/_(length|size)$|_equals$/.test(d.check))
      break;
    const max = d.maximum ?? d.length ?? d.size;
    if (max >= 0)
      caps.push([max, ch]);
  }
  return caps;
}
function attachSchema(issues, start, inst) {
  var _a3;
  for (let i = start; i < issues.length; i++) {
    (_a3 = issues[i]).schema ?? (_a3.schema = inst);
  }
}
function finalizeIssue(iss, ctx, config2) {
  var _a3;
  const traits = iss.inst?._zod?.traits;
  if (traits?.has("$ZodType")) {
    if (traits.has("$ZodCheck"))
      (_a3 = iss).schema ?? (_a3.schema = iss.inst);
    else
      iss.schema = iss.inst;
  }
  const schemaError = iss.schema !== iss.inst ? iss.schema?._zod.def?.error : void 0;
  const message = iss.message ? iss.message : unwrapMessage(iss.inst?._zod.def?.error?.(iss)) ?? unwrapMessage(schemaError?.(iss)) ?? unwrapMessage(ctx?.error?.(iss)) ?? unwrapMessage(config2.customError?.(iss)) ?? unwrapMessage(config2.localeError?.(iss)) ?? "Invalid input";
  const full = {};
  for (const k of Object.keys(iss)) {
    if (k === "inst" || k === "schema" || k === "continue" || k === "input" || k === "__proto__")
      continue;
    full[k] = iss[k];
  }
  full.path ?? (full.path = []);
  full.message = message;
  if (ctx?.reportInput) {
    full.input = iss.input;
  }
  return full;
}
function getSizableOrigin(input) {
  if (input instanceof Set)
    return "set";
  if (input instanceof Map)
    return "map";
  if (input instanceof File)
    return "file";
  return "unknown";
}
var highSurrogate = /[\uD800-\uDBFF]/;
function codePointLength(str) {
  const units = str.length;
  if (!highSurrogate.test(str))
    return units;
  let count = units;
  for (let i = 0; i < units - 1; i++) {
    if ((str.charCodeAt(i) & 64512) === 55296 && (str.charCodeAt(i + 1) & 64512) === 56320) {
      count--;
      i++;
    }
  }
  return count;
}
function getLengthableOrigin(input) {
  if (Array.isArray(input))
    return "array";
  if (typeof input === "string")
    return "string";
  return "unknown";
}
function parsedType(data) {
  const t = typeof data;
  switch (t) {
    case "number": {
      return Number.isNaN(data) ? "nan" : "number";
    }
    case "object": {
      if (data === null) {
        return "null";
      }
      if (Array.isArray(data)) {
        return "array";
      }
      const obj = data;
      if (obj && Object.getPrototypeOf(obj) !== Object.prototype && "constructor" in obj && obj.constructor) {
        return obj.constructor.name;
      }
    }
  }
  return t;
}
function issue(...args2) {
  const [iss, input, inst] = args2;
  if (typeof iss === "string") {
    return {
      message: iss,
      code: "custom",
      input,
      inst
    };
  }
  return { ...iss };
}
function cleanEnum(obj) {
  return Object.entries(obj).filter(([k, _]) => {
    return Number.isNaN(Number.parseInt(k, 10));
  }).map((el) => el[1]);
}
function base64ToUint8Array(base642) {
  const binaryString = atob(base642);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}
function uint8ArrayToBase64(bytes) {
  let binaryString = "";
  for (let i = 0; i < bytes.length; i++) {
    binaryString += String.fromCharCode(bytes[i]);
  }
  return btoa(binaryString);
}
function base64urlToUint8Array(base64url2) {
  const base642 = base64url2.replace(/-/g, "+").replace(/_/g, "/");
  const padding = "=".repeat((4 - base642.length % 4) % 4);
  return base64ToUint8Array(base642 + padding);
}
function uint8ArrayToBase64url(bytes) {
  return uint8ArrayToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}
function hexToUint8Array(hex) {
  const cleanHex = hex.replace(/^0x/, "");
  if (cleanHex.length % 2 !== 0) {
    throw new Error("Invalid hex string length");
  }
  const bytes = new Uint8Array(cleanHex.length / 2);
  for (let i = 0; i < cleanHex.length; i += 2) {
    bytes[i / 2] = Number.parseInt(cleanHex.slice(i, i + 2), 16);
  }
  return bytes;
}
function uint8ArrayToHex(bytes) {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}
var Class = class {
  constructor(..._args) {
  }
};
function members(proto, table) {
  for (const key in table) {
    const desc = Object.getOwnPropertyDescriptor(table, key);
    if (desc.get)
      Object.defineProperty(proto, key, { ...desc, enumerable: false });
    else
      defineBound(proto, key, desc.value);
  }
}
function own(inst, key, value, enumerable = true) {
  Object.defineProperty(inst, key, { configurable: true, writable: true, enumerable, value });
  return value;
}
function hide(inst, key, value) {
  return own(inst, key, value, false);
}
// @__NO_SIDE_EFFECTS__
function derived(computes, table) {
  for (const key in computes) {
    const compute = computes[key];
    Object.defineProperty(table, key, {
      configurable: true,
      enumerable: true,
      get() {
        return own(this, key, compute(this));
      },
      set(value) {
        own(this, key, value);
      }
    });
  }
  return table;
}
function defineBound(proto, key, fn) {
  Object.defineProperty(proto, key, {
    configurable: true,
    get() {
      return this == null ? fn : own(this, key, fn.bind(this));
    },
    set(value) {
      own(this, key, value);
    }
  });
}
function claim(inst, sentinel) {
  const proto = Object.getPrototypeOf(inst);
  return sentinel in proto ? void 0 : proto;
}
var installing;
var broke = false;
var breaker = {
  configurable: true,
  get() {
    broke = true;
    return void 0;
  }
};
function defineLazyInternal(inst, key, compute) {
  const proto = Object.getPrototypeOf(inst._zod);
  if (key in proto && installing !== inst._zod) {
    installing = void 0;
    return;
  }
  installing = inst._zod;
  Object.defineProperty(proto, key, {
    configurable: true,
    get() {
      Object.defineProperty(this, key, breaker);
      const outer = broke;
      broke = false;
      try {
        const value = compute(this);
        if (broke)
          delete this[key];
        else
          Object.defineProperty(this, key, { configurable: true, writable: true, value });
        broke = broke || outer;
        return value;
      } catch (err) {
        delete this[key];
        broke = broke || outer;
        throw err;
      }
    },
    set(value) {
      Object.defineProperty(this, key, { configurable: true, writable: true, value });
    }
  });
}
function installLazyProp(inst, key, make, enumerable) {
  const proto = claim(inst, key);
  if (!proto)
    return;
  Object.defineProperty(proto, key, {
    configurable: true,
    get() {
      const desc = { configurable: true, writable: true, enumerable, value: void 0 };
      Object.defineProperty(this, key, desc);
      desc.value = make(this);
      Object.defineProperty(this, key, desc);
      return desc.value;
    },
    set(value) {
      Object.defineProperty(this, key, { configurable: true, writable: true, enumerable, value });
    }
  });
}
var CONSTANT_CATCH = "~constantCatch";
function constantCatch(value) {
  const fn = () => value;
  fn[CONSTANT_CATCH] = true;
  return fn;
}

// node_modules/.pnpm/zod@4.6.7/node_modules/zod/v4/core/core.js
var _a;
var NEVER = /* @__PURE__ */ Object.freeze({
  status: "aborted"
});
var _zodDesc = { value: void 0, enumerable: false };
var _E = "captureStackTrace" in Error ? Error : null;
function newError(Definition) {
  const E = _E;
  if (E) {
    const saved2 = E.stackTraceLimit;
    if (typeof saved2 === "number") {
      try {
        E.stackTraceLimit = 0;
      } catch {
        _E = null;
        return new Definition();
      }
      try {
        return new Definition();
      } finally {
        E.stackTraceLimit = saved2;
      }
    }
  }
  return new Definition();
}
// @__NO_SIDE_EFFECTS__
function $constructor(name, initializer3, proto, params) {
  const zodProto = {};
  function Internals(def) {
    this.def = def;
    this.constr = _;
    this.traits = /* @__PURE__ */ new Set();
  }
  Internals.prototype = zodProto;
  const protoMembers = proto;
  const initialized = protoMembers && /* @__PURE__ */ new WeakSet();
  function init(inst, def) {
    if (!inst._zod) {
      _zodDesc.value = new Internals(def);
      try {
        Object.defineProperty(inst, "_zod", _zodDesc);
      } finally {
        _zodDesc.value = void 0;
      }
    } else if (inst._zod.traits.has(name)) {
      return;
    }
    inst._zod.traits.add(name);
    initializer3(inst, def);
    if (initialized) {
      const own2 = Object.getPrototypeOf(inst);
      const ctorProto = inst._zod.constr.prototype;
      let up = own2;
      while (up && up !== ctorProto)
        up = Object.getPrototypeOf(up);
      const target = up ?? own2;
      if (!initialized.has(target)) {
        initialized.add(target);
        members(target, protoMembers);
      }
    }
    const proto2 = _.prototype;
    for (const k in proto2) {
      if (!Object.prototype.hasOwnProperty.call(proto2, k))
        continue;
      if (!(k in inst)) {
        inst[k] = proto2[k].bind(inst);
      }
    }
  }
  const Parent = params?.Parent ?? Object;
  class Definition extends Parent {
  }
  Object.defineProperty(Definition, "name", { value: name });
  function _(def) {
    const inst = params?.Parent ? newError(Definition) : this;
    init(inst, def);
    const deferred2 = inst._zod.deferred;
    if (deferred2) {
      for (const fn of deferred2) {
        fn();
      }
      inst._zod.deferred = void 0;
    }
    const pp = globalThis.__zod_globalConfig?.postProcessor;
    if (pp)
      pp(inst);
    return inst;
  }
  Object.defineProperty(_, "init", { value: init });
  Object.defineProperty(_, Symbol.hasInstance, {
    value: (inst) => {
      if (params?.Parent && inst instanceof params.Parent)
        return true;
      return inst?._zod?.traits?.has(name);
    }
  });
  Object.defineProperty(_, "name", { value: name });
  return _;
}
var $ZodAsyncError = class extends Error {
  constructor() {
    super(`Encountered Promise during synchronous parse. Use .parseAsync() instead.`);
  }
};
var $ZodEncodeError = class extends Error {
  constructor(name) {
    super(`Encountered unidirectional transform during encode: ${name}`);
    this.name = "ZodEncodeError";
  }
};
(_a = globalThis).__zod_globalConfig ?? (_a.__zod_globalConfig = {});
var globalConfig = globalThis.__zod_globalConfig;
function config(newConfig) {
  if (newConfig)
    Object.assign(globalConfig, newConfig);
  return globalConfig;
}

// node_modules/.pnpm/zod@4.6.7/node_modules/zod/v4/core/errors.js
function _getMessage() {
  const internals = this._zod;
  internals.message ?? (internals.message = JSON.stringify(internals.def, jsonStringifyReplacer, 2));
  return internals.message;
}
function _setMessage(value) {
  this._zod.message = value;
}
var _messageDesc = {
  get: _getMessage,
  set: _setMessage,
  enumerable: true,
  configurable: true
};
var _issuesDesc = { value: void 0, enumerable: false };
var _installedToString = /* @__PURE__ */ new WeakSet([Object.prototype, Error.prototype]);
var initializer = (inst, def) => {
  inst.name = "$ZodError";
  _issuesDesc.value = def;
  Object.defineProperty(inst, "issues", _issuesDesc);
  _issuesDesc.value = void 0;
  Object.defineProperty(inst, "message", _messageDesc);
  const proto = Object.getPrototypeOf(inst);
  if (!_installedToString.has(proto)) {
    _installedToString.add(proto);
    Object.defineProperty(proto, "toString", {
      configurable: true,
      enumerable: false,
      get() {
        const value = () => this.message;
        Object.defineProperty(this, "toString", { value, configurable: true, writable: true });
        return value;
      },
      set(value) {
        Object.defineProperty(this, "toString", { value, configurable: true, writable: true });
      }
    });
  }
};
var $ZodError = $constructor("$ZodError", initializer);
var $ZodRealError = $constructor("$ZodError", initializer, void 0, {
  Parent: Error
});
function node(obj, key, make) {
  if (!Object.prototype.hasOwnProperty.call(obj, key)) {
    if (key === "__proto__") {
      Object.defineProperty(obj, key, { value: make(), writable: true, enumerable: true, configurable: true });
    } else {
      obj[key] = make();
    }
  }
  return obj[key];
}
function flattenError(error2, mapper = (issue2) => issue2.message) {
  const fieldErrors = {};
  const formErrors = [];
  for (const sub of error2.issues) {
    if (sub.path.length > 0) {
      node(fieldErrors, sub.path[0], () => []).push(mapper(sub));
    } else {
      formErrors.push(mapper(sub));
    }
  }
  return { formErrors, fieldErrors };
}
function formatError(error2, mapper = (issue2) => issue2.message) {
  const fieldErrors = { _errors: [] };
  const processError = (error3, path3 = []) => {
    for (const issue2 of error3.issues) {
      if (issue2.code === "invalid_union" && issue2.errors.length) {
        issue2.errors.map((issues) => processError({ issues }, [...path3, ...issue2.path]));
      } else if (issue2.code === "invalid_key") {
        processError({ issues: issue2.issues }, [...path3, ...issue2.path]);
      } else if (issue2.code === "invalid_element") {
        processError({ issues: issue2.issues }, [...path3, ...issue2.path]);
      } else {
        const fullpath = [...path3, ...issue2.path];
        if (fullpath.length === 0) {
          fieldErrors._errors.push(mapper(issue2));
        } else {
          let curr = fieldErrors;
          let i = 0;
          while (i < fullpath.length) {
            const el = fullpath[i];
            const terminal = i === fullpath.length - 1;
            if (el === "_errors") {
              if (terminal)
                curr._errors.push(mapper(issue2));
              i++;
              continue;
            }
            if (!Object.prototype.hasOwnProperty.call(curr, el)) {
              Object.defineProperty(curr, el, {
                value: { _errors: [] },
                enumerable: true,
                writable: true,
                configurable: true
              });
            }
            const node2 = curr[el];
            if (terminal) {
              node2._errors.push(mapper(issue2));
            }
            curr = node2;
            i++;
          }
        }
      }
    }
  };
  processError(error2);
  return fieldErrors;
}

// node_modules/.pnpm/zod@4.6.7/node_modules/zod/v4/core/parse.js
function finalizeParams(callee, params) {
  return { callee: params?.callee ?? callee, Err: params?.Err };
}
var _parse = (_Err) => {
  const fn = (schema, value, _ctx, _params) => {
    const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
    const result2 = schema._zod.run({ value, issues: [] }, ctx);
    if (result2 instanceof Promise) {
      throw new $ZodAsyncError();
    }
    if (result2.issues.length) {
      const e = new (_params?.Err ?? _Err)(result2.issues.map((iss) => finalizeIssue(iss, ctx, config())));
      captureStackTrace(e, _params?.callee ?? fn);
      throw e;
    }
    return result2.value;
  };
  return fn;
};
var _parseAsync = (_Err) => {
  const fn = async (schema, value, _ctx, params) => {
    const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
    let result2 = schema._zod.run({ value, issues: [] }, ctx);
    if (result2 instanceof Promise)
      result2 = await result2;
    if (result2.issues.length) {
      const e = new (params?.Err ?? _Err)(result2.issues.map((iss) => finalizeIssue(iss, ctx, config())));
      captureStackTrace(e, params?.callee ?? fn);
      throw e;
    }
    return result2.value;
  };
  return fn;
};
var _safeParse = (_Err) => (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
  const result2 = schema._zod.run({ value, issues: [] }, ctx);
  if (result2 instanceof Promise) {
    throw new $ZodAsyncError();
  }
  return result2.issues.length ? failure(_Err, result2.issues, ctx) : { success: true, data: result2.value };
};
function failure(Err, issues, ctx) {
  let error2;
  return {
    success: false,
    get error() {
      if (!error2) {
        error2 = new Err(issues.map((iss) => finalizeIssue(iss, ctx, config())));
        issues = void 0;
        ctx = void 0;
      }
      return error2;
    },
    set error(e) {
      error2 = e;
      issues = void 0;
      ctx = void 0;
    }
  };
}
var _safeParseAsync = (_Err) => async (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
  let result2 = schema._zod.run({ value, issues: [] }, ctx);
  if (result2 instanceof Promise)
    result2 = await result2;
  return result2.issues.length ? failure(_Err, result2.issues, ctx) : { success: true, data: result2.value };
};
var COMPILE_INVALID = /* @__PURE__ */ Symbol.for("zod.compile.invalid");
var COMPILE_FALLBACK = /* @__PURE__ */ Symbol.for("zod.compile.fallback");
var validate = ((schema, value, _ctx) => {
  const validator = schema._zod.bag.validator;
  if (validator !== void 0) {
    if (validator(value) !== COMPILE_INVALID)
      return true;
    if (validator.definite === true && _ctx === void 0)
      return false;
  }
  return validateFallback(schema, value, _ctx);
});
function validateFallback(schema, value, _ctx) {
  const ctx = _ctx ? { ..._ctx, async: false, abortEarly: true } : { async: false, abortEarly: true };
  const fallbackRun = schema._zod.bag.fallbackRun;
  let result2;
  if (fallbackRun) {
    ctx[COMPILE_FALLBACK] = true;
    result2 = fallbackRun({ value, issues: [] }, ctx);
  } else {
    result2 = schema._zod.run({ value, issues: [] }, ctx);
  }
  if (result2 instanceof Promise) {
    throw new $ZodAsyncError();
  }
  return result2.issues.length === 0;
}
var validateAsync = async (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: true, abortEarly: true } : { async: true, abortEarly: true };
  let result2 = schema._zod.run({ value, issues: [] }, ctx);
  if (result2 instanceof Promise)
    result2 = await result2;
  return result2.issues.length === 0;
};
var _encode = (_Err) => {
  const parse3 = _parse(_Err);
  const fn = (schema, value, _ctx, _params) => {
    const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
    return parse3(schema, value, ctx, finalizeParams(fn, _params));
  };
  return fn;
};
var _decode = (_Err) => {
  const parse3 = _parse(_Err);
  const fn = (schema, value, _ctx, _params) => {
    return parse3(schema, value, _ctx, finalizeParams(fn, _params));
  };
  return fn;
};
var _encodeAsync = (_Err) => {
  const parseAsync2 = _parseAsync(_Err);
  const fn = async (schema, value, _ctx, _params) => {
    const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
    return await parseAsync2(schema, value, ctx, finalizeParams(fn, _params));
  };
  return fn;
};
var _decodeAsync = (_Err) => {
  const parseAsync2 = _parseAsync(_Err);
  const fn = async (schema, value, _ctx, _params) => {
    return await parseAsync2(schema, value, _ctx, finalizeParams(fn, _params));
  };
  return fn;
};
var _safeEncode = (_Err) => (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
  return _safeParse(_Err)(schema, value, ctx);
};
var _safeDecode = (_Err) => (schema, value, _ctx) => {
  return _safeParse(_Err)(schema, value, _ctx);
};
var _safeEncodeAsync = (_Err) => async (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
  return _safeParseAsync(_Err)(schema, value, ctx);
};
var _safeDecodeAsync = (_Err) => async (schema, value, _ctx) => {
  return _safeParseAsync(_Err)(schema, value, _ctx);
};

// node_modules/.pnpm/zod@4.6.7/node_modules/zod/v4/core/regexes.js
var cuid = /^[cC][0-9a-z]{6,}$/;
var cuid2 = /^[0-9a-z]+$/;
var ulid = /^[0-7][0-9A-HJKMNP-TV-Za-hjkmnp-tv-z]{25}$/;
var xid = /^[0-9a-vA-V]{20}$/;
var ksuid = /^[A-Za-z0-9]{27}$/;
var nanoid = /^[a-zA-Z0-9_-]{21}$/;
function nanoidOfLength(length) {
  return new RegExp(`^[a-zA-Z0-9_-]{${length}}$`);
}
var duration = /^P(?:(\d+W)|(?!.*W)(?=\d|T\d)(\d+Y)?(\d+M)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+([.,]\d+)?S)?)?)$/;
var guid = /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/;
var uuid = (version2) => {
  if (!version2)
    return /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/;
  return new RegExp(`^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-${version2}[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12})$`);
};
var email = /^(?:[A-Za-z0-9_'+\-]+\.)*[A-Za-z0-9_'+\-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/;
var _emoji = `^(?=[\\s\\S]*[\\p{Extended_Pictographic}\\p{Regional_Indicator}\\u20E3])[\\p{Extended_Pictographic}\\p{Emoji_Component}]+$`;
function emoji() {
  return new RegExp(_emoji, "u");
}
var ipv4 = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])$/;
var ipv6 = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:))$/;
var cidrv4 = /^((25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\/([0-9]|[1-2][0-9]|3[0-2])$/;
var cidrv6 = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:))\/(12[0-8]|1[01][0-9]|[1-9]?[0-9])$/;
var base64 = /^$|^(?:[0-9a-zA-Z+/]{4})*(?:(?:[0-9a-zA-Z+/]{2}==)|(?:[0-9a-zA-Z+/]{3}=))?$/;
var base64url = /^(?:[A-Za-z0-9_-]{4})*(?:[A-Za-z0-9_-]{2,3})?$/;
var httpProtocol = /^https?$/;
var e164 = /^\+[1-9]\d{6,14}$/;
var dateSource = `(?:(?:\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)|(?:02)-(?:0[1-9]|1\\d|2[0-8])))`;
function anchor(source) {
  return new RegExp(`^${source}$`);
}
var date = /* @__PURE__ */ anchor(dateSource);
function timeSource(args2) {
  const hhmm = `(?:[01]\\d|2[0-3]):[0-5]\\d`;
  const regex = typeof args2.precision === "number" ? args2.precision === -1 ? `${hhmm}` : args2.precision === 0 ? `${hhmm}:[0-5]\\d` : `${hhmm}:[0-5]\\d\\.\\d{${args2.precision}}` : args2.seconds ? `${hhmm}:[0-5]\\d(?:\\.\\d+)?` : `${hhmm}(?::[0-5]\\d(?:\\.\\d+)?)?`;
  return regex;
}
function time(args2) {
  return new RegExp(`^${timeSource(args2)}$`);
}
function datetime(args2) {
  const opts = ["Z"];
  if (args2.offset)
    opts.push(`([+-](?:[01]\\d|2[0-3]):[0-5]\\d)`);
  const qualified = `${timeSource({ precision: args2.precision, seconds: true })}(?:${opts.join("|")})`;
  const timeRegex = args2.local ? `${qualified}|${timeSource({ precision: args2.precision })}` : qualified;
  return new RegExp(`^${dateSource}T(?:${timeRegex})$`);
}
var anyString = /^[\s\S]{0,}$/;
var integer = /^-?\d+$/;
var number = /^-?\d+(?:\.\d+)?$/;
var boolean = /^(?:true|false)$/i;
var _null = /^null$/i;
var lowercase = /^[^A-Z]*$/;
var uppercase = /^[^a-z]*$/;

// node_modules/.pnpm/zod@4.6.7/node_modules/zod/v4/core/checks.js
var $ZodCheck = /* @__PURE__ */ $constructor("$ZodCheck", (inst, def) => {
  var _a3;
  inst._zod ?? (inst._zod = {});
  inst._zod.def = def;
  (_a3 = inst._zod).onattach ?? (_a3.onattach = []);
});
var _whenHasLength = (payload) => {
  const val = payload.value;
  return !nullish(val) && val.length !== void 0;
};
var numericOriginMap = {
  number: "number",
  bigint: "bigint",
  object: "date"
};
var $ZodCheckLessThan = /* @__PURE__ */ $constructor("$ZodCheckLessThan", (inst, def) => {
  $ZodCheck.init(inst, def);
  const origin = numericOriginMap[typeof def.value];
  inst._zod.check = (payload) => {
    if (def.inclusive ? payload.value <= def.value : payload.value < def.value) {
      return;
    }
    payload.issues.push({
      origin: numericOriginMap[typeof payload.value] ?? origin,
      code: "too_big",
      maximum: typeof def.value === "object" ? def.value.getTime() : def.value,
      input: payload.value,
      inclusive: def.inclusive,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckGreaterThan = /* @__PURE__ */ $constructor("$ZodCheckGreaterThan", (inst, def) => {
  $ZodCheck.init(inst, def);
  const origin = numericOriginMap[typeof def.value];
  inst._zod.check = (payload) => {
    if (def.inclusive ? payload.value >= def.value : payload.value > def.value) {
      return;
    }
    payload.issues.push({
      origin: numericOriginMap[typeof payload.value] ?? origin,
      code: "too_small",
      minimum: typeof def.value === "object" ? def.value.getTime() : def.value,
      input: payload.value,
      inclusive: def.inclusive,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckMultipleOf = /* @__PURE__ */ $constructor("$ZodCheckMultipleOf", (inst, def) => {
  $ZodCheck.init(inst, def);
  inst._zod.check = (payload) => {
    if (typeof payload.value !== typeof def.value)
      throw new Error("Cannot mix number and bigint in multiple_of check.");
    const isMultiple = typeof payload.value === "bigint" ? (
      // `value % 0n` throws, and nothing is a multiple of zero — the number branch already fails this way via NaN
      def.value !== BigInt(0) && payload.value % def.value === BigInt(0)
    ) : floatSafeRemainder(payload.value, def.value) === 0;
    if (isMultiple)
      return;
    payload.issues.push({
      origin: typeof payload.value,
      code: "not_multiple_of",
      divisor: def.value,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckNumberFormat = /* @__PURE__ */ $constructor("$ZodCheckNumberFormat", (inst, def) => {
  $ZodCheck.init(inst, def);
  def.format = def.format || "float64";
  const isInt = def.format?.includes("int");
  const origin = isInt ? "int" : "number";
  const [minimum, maximum] = NUMBER_FORMAT_RANGES[def.format];
  inst._zod.check = (payload) => {
    const input = payload.value;
    if (isInt) {
      if (!Number.isInteger(input)) {
        payload.issues.push({
          expected: origin,
          format: def.format,
          code: "invalid_type",
          continue: false,
          input,
          inst
        });
        return;
      }
      if (!Number.isSafeInteger(input)) {
        if (input > 0) {
          payload.issues.push({
            input,
            code: "too_big",
            maximum: Number.MAX_SAFE_INTEGER,
            note: "Integers must be within the safe integer range.",
            inst,
            origin,
            inclusive: true,
            continue: !def.abort
          });
        } else {
          payload.issues.push({
            input,
            code: "too_small",
            minimum: Number.MIN_SAFE_INTEGER,
            note: "Integers must be within the safe integer range.",
            inst,
            origin,
            inclusive: true,
            continue: !def.abort
          });
        }
        return;
      }
    }
    if (input < minimum) {
      payload.issues.push({
        origin: "number",
        input,
        code: "too_small",
        minimum,
        inclusive: true,
        inst,
        continue: !def.abort
      });
    }
    if (input > maximum) {
      payload.issues.push({
        origin: "number",
        input,
        code: "too_big",
        maximum,
        inclusive: true,
        inst,
        continue: !def.abort
      });
    }
  };
});
var $ZodCheckMaxLength = /* @__PURE__ */ $constructor("$ZodCheckMaxLength", (inst, def) => {
  var _a3;
  $ZodCheck.init(inst, def);
  (_a3 = inst._zod.def).when ?? (_a3.when = _whenHasLength);
  inst._zod.check = (payload) => {
    const input = payload.value;
    const units = input.length;
    const length = typeof input === "string" && units > def.maximum ? codePointLength(input) : units;
    if (length <= def.maximum)
      return;
    const origin = getLengthableOrigin(input);
    payload.issues.push({
      origin,
      code: "too_big",
      maximum: def.maximum,
      inclusive: true,
      input,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckMinLength = /* @__PURE__ */ $constructor("$ZodCheckMinLength", (inst, def) => {
  var _a3;
  $ZodCheck.init(inst, def);
  (_a3 = inst._zod.def).when ?? (_a3.when = _whenHasLength);
  inst._zod.check = (payload) => {
    const input = payload.value;
    const units = input.length;
    const length = typeof input === "string" && units >= def.minimum && units < def.minimum * 2 ? codePointLength(input) : units;
    if (length >= def.minimum)
      return;
    const origin = getLengthableOrigin(input);
    payload.issues.push({
      origin,
      code: "too_small",
      minimum: def.minimum,
      inclusive: true,
      input,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckLengthEquals = /* @__PURE__ */ $constructor("$ZodCheckLengthEquals", (inst, def) => {
  var _a3;
  $ZodCheck.init(inst, def);
  (_a3 = inst._zod.def).when ?? (_a3.when = _whenHasLength);
  inst._zod.check = (payload) => {
    const input = payload.value;
    const units = input.length;
    const length = typeof input === "string" && units >= def.length && units <= def.length * 2 ? codePointLength(input) : units;
    if (length === def.length)
      return;
    const origin = getLengthableOrigin(input);
    const tooBig = length > def.length;
    payload.issues.push({
      origin,
      ...tooBig ? { code: "too_big", maximum: def.length } : { code: "too_small", minimum: def.length },
      inclusive: true,
      exact: true,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckStringFormat = /* @__PURE__ */ $constructor("$ZodCheckStringFormat", (inst, def) => {
  var _a3, _b;
  $ZodCheck.init(inst, def);
  if (def.pattern)
    (_a3 = inst._zod).check ?? (_a3.check = (payload) => {
      def.pattern.lastIndex = 0;
      if (def.pattern.test(payload.value))
        return;
      payload.issues.push({
        origin: "string",
        code: "invalid_format",
        format: def.format,
        input: payload.value,
        ...def.pattern ? { pattern: def.pattern.toString() } : {},
        inst,
        continue: !def.abort
      });
    });
  else
    (_b = inst._zod).check ?? (_b.check = () => {
    });
});
var $ZodCheckRegex = /* @__PURE__ */ $constructor("$ZodCheckRegex", (inst, def) => {
  $ZodCheckStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    def.pattern.lastIndex = 0;
    if (def.pattern.test(payload.value))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "regex",
      input: payload.value,
      pattern: def.pattern.toString(),
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckLowerCase = /* @__PURE__ */ $constructor("$ZodCheckLowerCase", (inst, def) => {
  def.pattern ?? (def.pattern = lowercase);
  $ZodCheckStringFormat.init(inst, def);
});
var $ZodCheckUpperCase = /* @__PURE__ */ $constructor("$ZodCheckUpperCase", (inst, def) => {
  def.pattern ?? (def.pattern = uppercase);
  $ZodCheckStringFormat.init(inst, def);
});
var $ZodCheckIncludes = /* @__PURE__ */ $constructor("$ZodCheckIncludes", (inst, def) => {
  $ZodCheck.init(inst, def);
  const escapedRegex = escapeRegex(def.includes);
  const pattern = new RegExp(typeof def.position === "number" ? `^.{${def.position},}${escapedRegex}` : escapedRegex);
  def.pattern = pattern;
  inst._zod.check = (payload) => {
    if (payload.value.includes(def.includes, def.position))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "includes",
      includes: def.includes,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckStartsWith = /* @__PURE__ */ $constructor("$ZodCheckStartsWith", (inst, def) => {
  $ZodCheck.init(inst, def);
  const pattern = new RegExp(`^${escapeRegex(def.prefix)}.*`);
  def.pattern ?? (def.pattern = pattern);
  inst._zod.check = (payload) => {
    if (payload.value.startsWith(def.prefix))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "starts_with",
      prefix: def.prefix,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckEndsWith = /* @__PURE__ */ $constructor("$ZodCheckEndsWith", (inst, def) => {
  $ZodCheck.init(inst, def);
  const pattern = new RegExp(`.*${escapeRegex(def.suffix)}$`);
  def.pattern ?? (def.pattern = pattern);
  inst._zod.check = (payload) => {
    if (payload.value.endsWith(def.suffix))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "ends_with",
      suffix: def.suffix,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckOverwrite = /* @__PURE__ */ $constructor("$ZodCheckOverwrite", (inst, def) => {
  $ZodCheck.init(inst, def);
  inst._zod.check = (payload) => {
    payload.value = def.tx(payload.value);
  };
});

// node_modules/.pnpm/zod@4.6.7/node_modules/zod/v4/core/doc.js
var Doc = class {
  constructor(args2 = [], closed = {}) {
    this.content = [];
    this.indent = 0;
    this.args = args2;
    this.closed = closed;
  }
  // the compiler catches a child's throw and keeps writing into this doc, so the indent has to unwind with it
  indented(fn) {
    this.indent += 1;
    try {
      fn(this);
    } finally {
      this.indent -= 1;
    }
  }
  write(arg) {
    if (typeof arg === "function") {
      arg(this, { execution: "sync" });
      arg(this, { execution: "async" });
      return;
    }
    const content = arg;
    const lines = content.split("\n").filter((x) => x);
    const minIndent = Math.min(...lines.map((x) => x.length - x.trimStart().length));
    const dedented = lines.map((x) => x.slice(minIndent)).map((x) => " ".repeat(this.indent * 2) + x);
    for (const line of dedented) {
      this.content.push(line);
    }
  }
  compile() {
    const F = Function;
    const content = this?.content ?? [``];
    const factory = new F(...Object.keys(this.closed), `return function (${this.args.join(", ")}) {
${content.join("\n")}
};`);
    return factory(...Object.values(this.closed));
  }
};

// node_modules/.pnpm/zod@4.6.7/node_modules/zod/v4/core/versions.js
var version = {
  major: 4,
  minor: 6,
  patch: 7
};

// node_modules/.pnpm/zod@4.6.7/node_modules/zod/v4/core/schemas.js
var $ZodType = /* @__PURE__ */ $constructor("$ZodType", (inst, def) => {
  var _a3;
  inst ?? (inst = {});
  inst._zod.def = def;
  inst._zod.bag = inst._zod.bag || {};
  inst._zod.version = version;
  const defChecks = inst._zod.def.checks;
  const checks = inst._zod.traits.has("$ZodCheck") ? [inst, ...defChecks ?? []] : defChecks?.length ? [...defChecks] : [];
  for (const ch of checks) {
    for (const fn of ch._zod.onattach) {
      fn(inst);
    }
  }
  if (checks.length === 0) {
    (_a3 = inst._zod).deferred ?? (_a3.deferred = []);
    inst._zod.deferred?.push(() => {
      inst._zod.run = inst._zod.parse;
    });
  } else {
    const runChecks = (payload, checks2, ctx) => {
      if (payload.memo)
        return payload;
      let isAborted = aborted(payload);
      let asyncResult;
      for (const ch of checks2) {
        if (ch._zod.def.when) {
          if (explicitlyAborted(payload))
            continue;
          const shouldRun = ch._zod.def.when(payload);
          if (!shouldRun)
            continue;
        } else if (isAborted) {
          continue;
        }
        const currLen = payload.issues.length;
        const _ = ch._zod.check(payload);
        if (_ instanceof Promise && ctx?.async === false) {
          throw new $ZodAsyncError();
        }
        if (asyncResult || _ instanceof Promise) {
          asyncResult = (asyncResult ?? Promise.resolve()).then(async () => {
            await _;
            const nextLen = payload.issues.length;
            if (nextLen === currLen)
              return;
            attachSchema(payload.issues, currLen, inst);
            if (!isAborted)
              isAborted = aborted(payload, currLen);
          });
        } else {
          const nextLen = payload.issues.length;
          if (nextLen === currLen)
            continue;
          attachSchema(payload.issues, currLen, inst);
          if (!isAborted)
            isAborted = aborted(payload, currLen);
        }
      }
      if (asyncResult) {
        return asyncResult.then(() => {
          return payload;
        });
      }
      return payload;
    };
    const handleCanaryResult = (canary, payload, ctx) => {
      if (aborted(canary)) {
        canary.aborted = true;
        return canary;
      }
      const checkResult = runChecks(payload, checks, ctx);
      if (checkResult instanceof Promise) {
        if (ctx.async === false)
          throw new $ZodAsyncError();
        return checkResult.then((checkResult2) => inst._zod.parse(checkResult2, ctx));
      }
      return inst._zod.parse(checkResult, ctx);
    };
    inst._zod.run = (payload, ctx) => {
      if (ctx.skipChecks) {
        return inst._zod.parse(payload, ctx);
      }
      if (ctx.direction === "backward") {
        const canary = inst._zod.parse({ value: payload.value, issues: [] }, { ...ctx, skipChecks: true });
        if (canary instanceof Promise) {
          return canary.then((canary2) => {
            return handleCanaryResult(canary2, payload, ctx);
          });
        }
        return handleCanaryResult(canary, payload, ctx);
      }
      const result2 = inst._zod.parse(payload, ctx);
      if (result2 instanceof Promise) {
        if (ctx.async === false)
          throw new $ZodAsyncError();
        return result2.then((result3) => runChecks(result3, checks, ctx));
      }
      return runChecks(result2, checks, ctx);
    };
  }
}, {
  // Wrappers extend this by installing a richer factory over it; reading it eagerly would defeat the laziness.
  get "~standard"() {
    return hide(this, "~standard", standardProps(this));
  },
  set "~standard"(value) {
    own(this, "~standard", value);
  }
});
var toStandardResult = (r, ctx) => r.issues.length ? { issues: r.issues.map((iss) => finalizeIssue(iss, ctx, config())) } : { value: r.value };
async function validateAsync2(inst, value) {
  const ctx = { async: true };
  return toStandardResult(await inst._zod.run({ value, issues: [] }, ctx), ctx);
}
function standardProps(inst) {
  return {
    validate: (value) => {
      const ctx = { async: false };
      try {
        const r = inst._zod.run({ value, issues: [] }, ctx);
        if (!(r instanceof Promise))
          return toStandardResult(r, ctx);
      } catch (_) {
      }
      return validateAsync2(inst, value);
    },
    vendor: "zod",
    version: 1
  };
}
var $ZodString = /* @__PURE__ */ $constructor("$ZodString", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = def.pattern ?? anyString;
  inst._zod.parse = (payload, _) => {
    if (def.coerce)
      try {
        payload.value = String(payload.value);
      } catch (_2) {
      }
    if (typeof payload.value === "string")
      return payload;
    payload.issues.push({
      expected: "string",
      code: "invalid_type",
      input: payload.value,
      inst
    });
    return payload;
  };
});
var $ZodStringFormat = /* @__PURE__ */ $constructor("$ZodStringFormat", (inst, def) => {
  $ZodCheckStringFormat.init(inst, def);
  $ZodString.init(inst, def);
});
var $ZodGUID = /* @__PURE__ */ $constructor("$ZodGUID", (inst, def) => {
  def.pattern ?? (def.pattern = guid);
  $ZodStringFormat.init(inst, def);
});
var $ZodUUID = /* @__PURE__ */ $constructor("$ZodUUID", (inst, def) => {
  if (def.version) {
    const versionMap = {
      v1: 1,
      v2: 2,
      v3: 3,
      v4: 4,
      v5: 5,
      v6: 6,
      v7: 7,
      v8: 8
    };
    const v = versionMap[def.version];
    if (v === void 0)
      throw new Error(`Invalid UUID version: "${def.version}"`);
    def.pattern ?? (def.pattern = uuid(v));
  } else
    def.pattern ?? (def.pattern = uuid());
  $ZodStringFormat.init(inst, def);
});
var $ZodEmail = /* @__PURE__ */ $constructor("$ZodEmail", (inst, def) => {
  def.pattern ?? (def.pattern = email);
  $ZodStringFormat.init(inst, def);
});
var URL_BAD_FORMAT = 1;
var URL_UNPARSEABLE = 2;
function canParseURL(input) {
  try {
    if (typeof URL !== "undefined" && typeof URL.canParse === "function")
      return URL.canParse(input);
    new URL(input);
    return true;
  } catch {
    return false;
  }
}
function validateURL(trimmed, def) {
  if (!("normalize" in def) && !("hostname" in def) && !("protocol" in def)) {
    return canParseURL(trimmed) || URL_UNPARSEABLE;
  }
  return parseURLObject(trimmed, def);
}
function parseURLObject(trimmed, def) {
  if (!def.normalize && def.protocol?.source === httpProtocol.source && !/^https?:\/\//i.test(trimmed)) {
    return URL_BAD_FORMAT;
  }
  try {
    if (typeof URL !== "undefined") {
      const URLStatic = URL;
      if (typeof URLStatic.parse === "function")
        return URLStatic.parse(trimmed) ?? URL_UNPARSEABLE;
    }
    return new URL(trimmed);
  } catch {
    return URL_UNPARSEABLE;
  }
}
var asciiTabOrNewline = /[\t\n\r]/g;
function stripTabAndNewline(value) {
  return value.replace(asciiTabOrNewline, "");
}
function urlHostnameOk(url3, hostname) {
  hostname.lastIndex = 0;
  return hostname.test(url3.hostname);
}
function urlProtocolOk(url3, protocol) {
  protocol.lastIndex = 0;
  return protocol.test(url3.protocol.endsWith(":") ? url3.protocol.slice(0, -1) : url3.protocol);
}
var $ZodURL = /* @__PURE__ */ $constructor("$ZodURL", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    try {
      const trimmed = payload.value.trim();
      const url3 = validateURL(trimmed, def);
      if (url3 === URL_BAD_FORMAT) {
        payload.issues.push({
          code: "invalid_format",
          format: "url",
          note: "Invalid URL format",
          input: payload.value,
          inst,
          continue: !def.abort
        });
        return;
      }
      if (url3 === URL_UNPARSEABLE) {
        payload.issues.push({
          code: "invalid_format",
          format: "url",
          input: payload.value,
          inst,
          continue: !def.abort
        });
        return;
      }
      if (url3 === true) {
        payload.value = stripTabAndNewline(trimmed);
        return;
      }
      if (def.hostname && !urlHostnameOk(url3, def.hostname)) {
        payload.issues.push({
          code: "invalid_format",
          format: "url",
          note: "Invalid hostname",
          pattern: def.hostname.source,
          input: payload.value,
          inst,
          continue: !def.abort
        });
      }
      if (def.protocol && !urlProtocolOk(url3, def.protocol)) {
        payload.issues.push({
          code: "invalid_format",
          format: "url",
          note: "Invalid protocol",
          pattern: def.protocol.source,
          input: payload.value,
          inst,
          continue: !def.abort
        });
      }
      payload.value = def.normalize ? url3.href : stripTabAndNewline(trimmed);
      return;
    } catch (_) {
      payload.issues.push({
        code: "invalid_format",
        format: "url",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
var $ZodEmoji = /* @__PURE__ */ $constructor("$ZodEmoji", (inst, def) => {
  def.pattern ?? (def.pattern = emoji());
  $ZodStringFormat.init(inst, def);
});
var $ZodNanoID = /* @__PURE__ */ $constructor("$ZodNanoID", (inst, def) => {
  if (def.length !== void 0 && (!Number.isInteger(def.length) || def.length < 1))
    throw new Error(`Invalid nanoid length: ${def.length}`);
  def.pattern ?? (def.pattern = def.length === void 0 ? nanoid : nanoidOfLength(def.length));
  $ZodStringFormat.init(inst, def);
});
var $ZodCUID = /* @__PURE__ */ $constructor("$ZodCUID", (inst, def) => {
  def.pattern ?? (def.pattern = cuid);
  $ZodStringFormat.init(inst, def);
});
var $ZodCUID2 = /* @__PURE__ */ $constructor("$ZodCUID2", (inst, def) => {
  def.pattern ?? (def.pattern = cuid2);
  $ZodStringFormat.init(inst, def);
});
var $ZodULID = /* @__PURE__ */ $constructor("$ZodULID", (inst, def) => {
  def.pattern ?? (def.pattern = ulid);
  $ZodStringFormat.init(inst, def);
});
var $ZodXID = /* @__PURE__ */ $constructor("$ZodXID", (inst, def) => {
  def.pattern ?? (def.pattern = xid);
  $ZodStringFormat.init(inst, def);
});
var $ZodKSUID = /* @__PURE__ */ $constructor("$ZodKSUID", (inst, def) => {
  def.pattern ?? (def.pattern = ksuid);
  $ZodStringFormat.init(inst, def);
});
var $ZodISODateTime = /* @__PURE__ */ $constructor("$ZodISODateTime", (inst, def) => {
  def.pattern ?? (def.pattern = datetime(def));
  $ZodStringFormat.init(inst, def);
});
var $ZodISODate = /* @__PURE__ */ $constructor("$ZodISODate", (inst, def) => {
  def.pattern ?? (def.pattern = date);
  $ZodStringFormat.init(inst, def);
});
var $ZodISOTime = /* @__PURE__ */ $constructor("$ZodISOTime", (inst, def) => {
  def.pattern ?? (def.pattern = time(def));
  $ZodStringFormat.init(inst, def);
});
var $ZodISODuration = /* @__PURE__ */ $constructor("$ZodISODuration", (inst, def) => {
  def.pattern ?? (def.pattern = duration);
  $ZodStringFormat.init(inst, def);
});
var $ZodIPv4 = /* @__PURE__ */ $constructor("$ZodIPv4", (inst, def) => {
  def.pattern ?? (def.pattern = ipv4);
  $ZodStringFormat.init(inst, def);
});
var ipv6Alphabet = /^[0-9a-fA-F:.]+$/;
function isValidIPv6(value) {
  if (!ipv6Alphabet.test(value))
    return false;
  return canParseURL(`http://[${value}]`);
}
var $ZodIPv6 = /* @__PURE__ */ $constructor("$ZodIPv6", (inst, def) => {
  def.pattern ?? (def.pattern = ipv6);
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (!isValidIPv6(payload.value)) {
      payload.issues.push({
        code: "invalid_format",
        format: "ipv6",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
var $ZodCIDRv4 = /* @__PURE__ */ $constructor("$ZodCIDRv4", (inst, def) => {
  def.pattern ?? (def.pattern = cidrv4);
  $ZodStringFormat.init(inst, def);
});
function isValidCIDRv6(value) {
  const parts = value.split("/");
  if (parts.length !== 2)
    return false;
  const [address, prefix] = parts;
  if (!prefix)
    return false;
  const prefixNum = Number(prefix);
  if (`${prefixNum}` !== prefix)
    return false;
  if (prefixNum < 0 || prefixNum > 128)
    return false;
  return isValidIPv6(address);
}
var $ZodCIDRv6 = /* @__PURE__ */ $constructor("$ZodCIDRv6", (inst, def) => {
  def.pattern ?? (def.pattern = cidrv6);
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (!isValidCIDRv6(payload.value)) {
      payload.issues.push({
        code: "invalid_format",
        format: "cidrv6",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
function isValidBase64(data) {
  if (data === "")
    return true;
  if (/\s/.test(data))
    return false;
  if (data.length % 4 !== 0)
    return false;
  try {
    atob(data);
    return true;
  } catch {
    return false;
  }
}
var base64Charset = /^[0-9a-zA-Z+/]*={0,2}$/;
var $ZodBase64 = /* @__PURE__ */ $constructor("$ZodBase64", (inst, def) => {
  def.pattern ?? (def.pattern = base64Charset);
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (isValidBase64(payload.value))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "base64",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var base64urlCharset = /^[A-Za-z0-9_-]*$/;
function isValidBase64URL(data) {
  if (!base64urlCharset.test(data))
    return false;
  const base642 = data.replace(/[-_]/g, (c) => c === "-" ? "+" : "/");
  const padded = base642.padEnd(Math.ceil(base642.length / 4) * 4, "=");
  return isValidBase64(padded);
}
var $ZodBase64URL = /* @__PURE__ */ $constructor("$ZodBase64URL", (inst, def) => {
  def.pattern ?? (def.pattern = base64urlCharset);
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (isValidBase64URL(payload.value))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "base64url",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodE164 = /* @__PURE__ */ $constructor("$ZodE164", (inst, def) => {
  def.pattern ?? (def.pattern = e164);
  $ZodStringFormat.init(inst, def);
});
function isValidJWT(token, algorithm = null) {
  try {
    const tokensParts = token.split(".");
    if (tokensParts.length !== 3)
      return false;
    const [header] = tokensParts;
    if (!header)
      return false;
    const parsedHeader = JSON.parse(atob(header));
    if ("typ" in parsedHeader && parsedHeader?.typ !== "JWT")
      return false;
    if (!parsedHeader.alg)
      return false;
    if (algorithm && (!("alg" in parsedHeader) || parsedHeader.alg !== algorithm))
      return false;
    return true;
  } catch {
    return false;
  }
}
var $ZodJWT = /* @__PURE__ */ $constructor("$ZodJWT", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (isValidJWT(payload.value, def.alg))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "jwt",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodNumber = /* @__PURE__ */ $constructor("$ZodNumber", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = number;
  inst._zod.parse = (payload, _ctx) => {
    if (def.coerce)
      try {
        payload.value = Number(payload.value);
      } catch (_) {
      }
    const input = payload.value;
    if (typeof input === "number" && !Number.isNaN(input) && Number.isFinite(input)) {
      return payload;
    }
    const received3 = typeof input === "number" ? Number.isNaN(input) ? "NaN" : !Number.isFinite(input) ? String(input) : void 0 : void 0;
    payload.issues.push({
      expected: "number",
      code: "invalid_type",
      input,
      inst,
      ...received3 ? { received: received3 } : {}
    });
    return payload;
  };
});
var $ZodNumberFormat = /* @__PURE__ */ $constructor("$ZodNumberFormat", (inst, def) => {
  $ZodCheckNumberFormat.init(inst, def);
  $ZodNumber.init(inst, def);
});
var $ZodBoolean = /* @__PURE__ */ $constructor("$ZodBoolean", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = boolean;
  inst._zod.parse = (payload, _ctx) => {
    if (def.coerce)
      try {
        payload.value = Boolean(payload.value);
      } catch (_) {
      }
    const input = payload.value;
    if (typeof input === "boolean")
      return payload;
    payload.issues.push({
      expected: "boolean",
      code: "invalid_type",
      input,
      inst
    });
    return payload;
  };
});
var $ZodNull = /* @__PURE__ */ $constructor("$ZodNull", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = _null;
  inst._zod.values = /* @__PURE__ */ new Set([null]);
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (input === null)
      return payload;
    payload.issues.push({
      expected: "null",
      code: "invalid_type",
      input,
      inst
    });
    return payload;
  };
});
var $ZodUnknown = /* @__PURE__ */ $constructor("$ZodUnknown", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload) => payload;
});
var $ZodNever = /* @__PURE__ */ $constructor("$ZodNever", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, _ctx) => {
    payload.issues.push({
      expected: "never",
      code: "invalid_type",
      input: payload.value,
      inst
    });
    return payload;
  };
});
function capSize(inst, size) {
  const caps = sizeCaps(inst._zod.def.checks);
  if (!caps.length)
    return;
  const cap = Math.min(...caps.map((c) => c[0]));
  const parse3 = inst._zod.parse;
  inst._zod.parse = (payload, ctx) => {
    const n = size(payload.value);
    if (n > cap && !ctx?.skipChecks && ctx?.direction !== "backward") {
      for (const [max, ch] of sizeCaps(inst._zod.def.checks)) {
        if (n > max && ch._zod.def.when(payload)) {
          const start = payload.issues.length;
          ch._zod.check(payload);
          payload.issues[start].continue = false;
          attachSchema(payload.issues, start, inst);
          return payload;
        }
      }
    }
    return parse3(payload, ctx);
  };
}
var arraySize = (input) => Array.isArray(input) ? input.length : -1;
function handleArrayResult(result2, final, index) {
  if (result2.issues.length) {
    final.issues.push(...prefixIssues(index, result2.issues));
  }
  final.value[index] = result2.value;
}
var $ZodArray = /* @__PURE__ */ $constructor("$ZodArray", (inst, def) => {
  $ZodType.init(inst, def);
  const memo2 = globalConfig.memoizer;
  memo2?.attach(inst);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    if (!Array.isArray(input)) {
      payload.issues.push({
        expected: "array",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    payload.value = memo2 ? memo2.alloc(inst, payload, Array(input.length), ctx) : Array(input.length);
    const proms = [];
    const abortEarly = ctx?.abortEarly;
    for (let i = 0; i < input.length; i++) {
      const item = input[i];
      const result2 = def.element._zod.run({
        value: item,
        issues: []
      }, ctx);
      if (result2 instanceof Promise) {
        proms.push(result2.then((result3) => handleArrayResult(result3, payload, i)));
      } else {
        handleArrayResult(result2, payload, i);
        if (abortEarly && result2.issues.length !== 0 && aborted(result2))
          break;
      }
    }
    if (proms.length) {
      return Promise.all(proms).then(() => payload);
    }
    return payload;
  };
  capSize(inst, arraySize);
});
function handlePropertyResult(result2, final, key, input, optin, optout) {
  const isPresent = key in input;
  const isOptionalOut = optout === "optional";
  if (!isPresent && isOptionalOut && optin === "optional") {
    return;
  }
  if (result2.issues.length) {
    if (optin !== void 0 && isOptionalOut && !isPresent) {
      return;
    }
    final.issues.push(...prefixIssues(key, result2.issues));
  }
  if (!isPresent && optin === void 0) {
    if (!result2.issues.length) {
      final.issues.push({
        code: "invalid_type",
        expected: "nonoptional",
        input: void 0,
        path: [key]
      });
    }
    return;
  }
  if (result2.value === void 0) {
    if (isPresent || optin === "defaulted" && !isOptionalOut) {
      final.value[key] = void 0;
    }
  } else {
    final.value[key] = result2.value;
  }
}
var NO_SYMBOL_KEYS = [];
function normalizeDef(def) {
  const keys = Object.keys(def.shape);
  const ownSymbols = Object.getOwnPropertySymbols(def.shape);
  const symbolKeys = ownSymbols.length ? ownSymbols : NO_SYMBOL_KEYS;
  const allKeys = symbolKeys.length ? [...keys, ...symbolKeys] : keys;
  for (const k of allKeys) {
    if (!def.shape?.[k]?._zod?.traits?.has("$ZodType")) {
      throw new Error(`Invalid element at key "${String(k)}": expected a Zod schema`);
    }
  }
  const okeys = optionalKeys(def.shape);
  return {
    ...def,
    allKeys,
    symbolKeys,
    // string-only: handleCatchall matches it against `for...in`, which never yields a symbol
    keySet: new Set(keys),
    numKeys: keys.length,
    optionalKeys: new Set(okeys)
  };
}
function handleCatchall(proms, input, payload, ctx, def, inst, abortEarly) {
  const unrecognized = [];
  const keySet = def.keySet;
  const _catchall = def.catchall._zod;
  const t = _catchall.def.type;
  const optin = _catchall.optin;
  const optout = _catchall.optout;
  let seen = 0;
  for (const key in input) {
    if (abortEarly && payload.issues.length !== seen) {
      if (aborted(payload, seen))
        break;
      seen = payload.issues.length;
    }
    if (keySet.has(key))
      continue;
    if (key === "__proto__") {
      if (t === "never")
        unrecognized.push(key);
      continue;
    }
    if (t === "never") {
      unrecognized.push(key);
      continue;
    }
    const r = _catchall.run({ value: input[key], issues: [] }, ctx);
    if (r instanceof Promise) {
      proms.push(r.then((r2) => handlePropertyResult(r2, payload, key, input, optin, optout)));
    } else {
      handlePropertyResult(r, payload, key, input, optin, optout);
    }
  }
  if (unrecognized.length) {
    payload.issues.push({
      code: "unrecognized_keys",
      keys: unrecognized,
      input,
      inst,
      // Describes the shape of the input, not the validity of the parsed value, so it never aborts. The parse still fails; the schema's own checks just get to run first, and an enclosing intersection can reconcile the key against a sibling operand.
      continue: true
    });
  }
  if (!proms.length)
    return payload;
  return Promise.all(proms).then(() => {
    return payload;
  });
}
var $ZodObject = /* @__PURE__ */ $constructor("$ZodObject", (inst, def) => {
  $ZodType.init(inst, def);
  const desc = Object.getOwnPropertyDescriptor(def, "shape");
  const sh = desc?.get ? desc.get.raw : def.shape ?? {};
  if (sh) {
    const get = () => {
      const newSh = { ...sh };
      Object.defineProperty(def, "shape", { value: newSh });
      get.raw = newSh;
      return newSh;
    };
    get.raw = sh;
    Object.defineProperty(def, "shape", { get });
  }
  const _normalized = cached(() => normalizeDef(def));
  defineLazyInternal(inst, "propValues", (zod) => {
    const shape = zod.def.shape;
    const propValues = {};
    for (const key in shape) {
      const field = shape[key]._zod;
      if (field.values) {
        if (!Object.prototype.hasOwnProperty.call(propValues, key)) {
          assignProp(propValues, key, /* @__PURE__ */ new Set());
        }
        for (const v of field.values)
          propValues[key].add(v);
        if (field.optin !== void 0)
          propValues[key].add(void 0);
      }
    }
    return propValues;
  });
  const isObject2 = isObject;
  const catchall = def.catchall;
  let value;
  const memo2 = globalConfig.memoizer;
  memo2?.attach(inst);
  inst._zod.parse = (payload, ctx) => {
    value ?? (value = _normalized.value);
    const input = payload.value;
    if (!isObject2(input)) {
      payload.issues.push({
        expected: "object",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    payload.value = memo2 ? memo2.alloc(inst, payload, {}, ctx) : {};
    const proms = [];
    const shape = value.shape;
    const abortEarly = ctx?.abortEarly;
    let seen = payload.issues.length;
    for (const key of value.allKeys) {
      if (abortEarly && payload.issues.length !== seen) {
        if (aborted(payload, seen))
          break;
        seen = payload.issues.length;
      }
      if (key === "__proto__")
        continue;
      const el = shape[key];
      const optin = el._zod.optin;
      const optout = el._zod.optout;
      const r = el._zod.run({ value: input[key], issues: [] }, ctx);
      if (r instanceof Promise) {
        proms.push(r.then((r2) => handlePropertyResult(r2, payload, key, input, optin, optout)));
      } else {
        handlePropertyResult(r, payload, key, input, optin, optout);
      }
    }
    if (!catchall) {
      return proms.length ? Promise.all(proms).then(() => payload) : payload;
    }
    return handleCatchall(proms, input, payload, ctx, _normalized.value, inst, abortEarly === true);
  };
});
var $ZodObjectJIT = /* @__PURE__ */ $constructor("$ZodObjectJIT", (inst, def) => {
  $ZodObject.init(inst, def);
  const superParse = inst._zod.parse;
  const _normalized = cached(() => normalizeDef(def));
  const memo2 = globalConfig.memoizer;
  const generateFastpass = (shape) => {
    const normalized = _normalized.value;
    const syms = normalized.symbolKeys;
    const doc = new Doc(["payload", "ctx"], { shape, inst, memo: memo2, syms });
    const parseStr = (k) => `shape[${k}]._zod.run({ value: input[${k}], issues: [] }, ctx)`;
    const prefixStr = (id, k) => `
          let ${id}_ab = false;
          for (let i = 0; i < ${id}.issues.length; i++) {
            const iss = ${id}.issues[i];
            iss.path = iss.path ? [${k}, ...iss.path] : [${k}];
            payload.issues.push(iss);
            if (iss.continue !== true) ${id}_ab = true;
          }
          if (${id}_ab && ctx && ctx.abortEarly) {
            payload.value = newResult;
            return payload;
          }`;
    doc.write(`const input = payload.value;`);
    const ids = /* @__PURE__ */ Object.create(null);
    let counter = 0;
    for (const key of normalized.allKeys) {
      ids[key] = `key_${counter++}`;
    }
    doc.write(memo2 ? `const newResult = memo.alloc(inst, payload, {}, ctx);` : `const newResult = {};`);
    for (const key of normalized.allKeys) {
      if (key === "__proto__")
        continue;
      const id = ids[key];
      const k = typeof key === "symbol" ? `syms[${syms.indexOf(key)}]` : esc(key);
      const isPresent = `${k} in input`;
      const schema = shape[key];
      const optin = schema?._zod?.optin;
      const isOptionalIn = optin !== void 0;
      const isOptionalOut = schema?._zod?.optout === "optional";
      doc.write(`const ${id} = ${parseStr(k)};`);
      if (isOptionalIn && isOptionalOut) {
        const assign = optin === "optional" ? `${id}_present` : `${id}.value !== undefined || ${id}_present`;
        doc.write(`
        const ${id}_present = ${isPresent};
        if (!${id}.issues.length || ${id}_present) {
          if (${id}.issues.length) {${prefixStr(id, k)}
          }

          if (${assign}) {
            newResult[${k}] = ${id}.value;
          }
        }

      `);
      } else if (!isOptionalIn) {
        doc.write(`
        const ${id}_present = ${isPresent};
        if (${id}.issues.length) {${prefixStr(id, k)}
        }
        if (!${id}_present && !${id}.issues.length) {
          payload.issues.push({
            code: "invalid_type",
            expected: "nonoptional",
            input: undefined,
            path: [${k}]
          });
          if (ctx && ctx.abortEarly) {
            payload.value = newResult;
            return payload;
          }
        }

        if (${id}_present) {
          newResult[${k}] = ${id}.value;
        }

      `);
      } else {
        doc.write(`
        if (${id}.issues.length) {${prefixStr(id, k)}
        }
      `);
        if (optin === "defaulted") {
          doc.write(`newResult[${k}] = ${id}.value;`);
        } else {
          doc.write(`
        if (${id}.value !== undefined || ${isPresent}) {
          newResult[${k}] = ${id}.value;
        }
      `);
        }
      }
    }
    doc.write(`payload.value = newResult;`);
    doc.write(`return payload;`);
    return doc.compile();
  };
  let fastpass;
  const isObject2 = isObject;
  const jit = !globalConfig.jitless;
  const allowsEval2 = allowsEval;
  const fastEnabled = jit && allowsEval2.value;
  const catchall = def.catchall;
  let value;
  inst._zod.parse = (payload, ctx) => {
    value ?? (value = _normalized.value);
    const input = payload.value;
    if (!isObject2(input)) {
      payload.issues.push({
        expected: "object",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    if (jit && fastEnabled && ctx?.async === false && ctx.jitless !== true) {
      if (!fastpass)
        fastpass = generateFastpass(def.shape);
      payload = fastpass(payload, ctx);
      if (!catchall)
        return payload;
      return handleCatchall([], input, payload, ctx, value, inst, ctx?.abortEarly === true);
    }
    return superParse(payload, ctx);
  };
});
function handleUnionResults(results, final, inst, ctx) {
  for (const result2 of results) {
    if (result2.issues.length === 0) {
      final.value = result2.value;
      return final;
    }
  }
  const nonaborted = results.filter((r) => !aborted(r));
  if (nonaborted.length === 1) {
    final.value = nonaborted[0].value;
    return nonaborted[0];
  }
  final.issues.push({
    code: "invalid_union",
    input: final.value,
    inst,
    errors: results.map((result2) => result2.issues.map((iss) => finalizeIssue(iss, ctx, config())))
  });
  return final;
}
var $ZodUnion = /* @__PURE__ */ $constructor("$ZodUnion", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.options.some((o) => o._zod.optin === "defaulted") ? "defaulted" : zod.def.options.some((o) => o._zod.optin !== void 0) ? "optional" : void 0);
  defineLazyInternal(inst, "optout", (zod) => zod.def.options.some((o) => o._zod.optout === "optional") ? "optional" : void 0);
  defineLazyInternal(inst, "values", (zod) => {
    if (zod.def.options.every((o) => o._zod.values)) {
      return new Set(zod.def.options.flatMap((option) => Array.from(option._zod.values)));
    }
    return void 0;
  });
  defineLazyInternal(inst, "pattern", (zod) => {
    if (zod.def.options.every((o) => o._zod.pattern)) {
      const patterns = zod.def.options.map((o) => o._zod.pattern);
      return new RegExp(`^(${patterns.map((p) => cleanRegex(p.source)).join("|")})$`);
    }
    return void 0;
  });
  const first = def.options.length === 1 ? def.options[0]._zod.run : null;
  inst._zod.parse = (payload, ctx) => {
    if (first) {
      return first(payload, ctx);
    }
    let async = false;
    const results = [];
    for (const option of def.options) {
      const result2 = option._zod.run({
        value: payload.value,
        issues: []
      }, ctx);
      if (result2 instanceof Promise) {
        results.push(result2);
        async = true;
      } else {
        if (result2.issues.length === 0)
          return result2;
        results.push(result2);
      }
    }
    if (!async)
      return handleUnionResults(results, payload, inst, ctx);
    return Promise.all(results).then((results2) => {
      return handleUnionResults(results2, payload, inst, ctx);
    });
  };
});
function discriminatorMap(def) {
  const map = /* @__PURE__ */ new Map();
  for (const option of def.options) {
    const values = option._zod.propValues?.[def.discriminator];
    if (!values || values.size === 0)
      throw new Error(`Invalid discriminated union option at index "${def.options.indexOf(option)}"`);
    for (const value of values) {
      if (map.has(value)) {
        if (value !== void 0)
          throw new Error(`Duplicate discriminator value "${String(value)}"`);
        map.set(value, null);
      } else {
        map.set(value, option);
      }
    }
  }
  return map;
}
var $ZodDiscriminatedUnion = /* @__PURE__ */ $constructor("$ZodDiscriminatedUnion", (inst, def) => {
  def.inclusive = false;
  $ZodUnion.init(inst, def);
  const _super = inst._zod.parse;
  defineLazyInternal(inst, "propValues", (zod) => {
    const propValues = {};
    let undefinedCount = 0;
    for (const option of zod.def.options) {
      const pv = option._zod.propValues;
      if (!pv || Object.keys(pv).length === 0)
        throw new Error(`Invalid discriminated union option at index "${zod.def.options.indexOf(option)}"`);
      if (pv[zod.def.discriminator]?.has(void 0))
        undefinedCount++;
      for (const [k, v] of Object.entries(pv)) {
        if (!Object.prototype.hasOwnProperty.call(propValues, k)) {
          assignProp(propValues, k, /* @__PURE__ */ new Set());
        }
        for (const val of v) {
          propValues[k].add(val);
        }
      }
    }
    if (!zod.def.unionFallback && undefinedCount > 1)
      propValues[zod.def.discriminator]?.delete(void 0);
    return propValues;
  });
  def.options.forEach((option, i) => {
    const propShape = rawShape(option._zod.def);
    if (propShape && !Object.prototype.hasOwnProperty.call(propShape, def.discriminator)) {
      throw new Error(`Invalid discriminated union option at index "${i}"`);
    }
  });
  const disc = cached(() => discriminatorMap(def));
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    if (!isObject(input)) {
      payload.issues.push({
        code: "invalid_type",
        expected: "object",
        input,
        inst
      });
      return payload;
    }
    const value = input?.[def.discriminator];
    const opt = disc.value.get(value);
    if (opt && (value !== void 0 || ctx.direction !== "backward")) {
      return opt._zod.run(payload, ctx);
    }
    if (def.unionFallback || ctx.direction === "backward") {
      return _super(payload, ctx);
    }
    payload.issues.push({
      code: "invalid_union",
      errors: [],
      note: "No matching discriminator",
      discriminator: def.discriminator,
      options: Array.from(disc.value.keys()).filter((value2) => disc.value.get(value2) !== null),
      input,
      path: [def.discriminator],
      inst
    });
    return payload;
  };
});
var $ZodIntersection = /* @__PURE__ */ $constructor("$ZodIntersection", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    const left = def.left._zod.run({ value: input, issues: [] }, ctx);
    const right = def.right._zod.run({ value: input, issues: [] }, ctx);
    const async = left instanceof Promise || right instanceof Promise;
    if (async) {
      return Promise.all([left, right]).then(([left2, right2]) => {
        return handleIntersectionResults(payload, left2, right2);
      });
    }
    return handleIntersectionResults(payload, left, right);
  };
});
function mergeValues(a, b) {
  if (a === b) {
    return { valid: true, data: a };
  }
  if (a instanceof Date && b instanceof Date && +a === +b) {
    return { valid: true, data: a };
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const bKeys = Object.keys(b);
    const sharedKeys = Object.keys(a).filter((key) => bKeys.indexOf(key) !== -1);
    const newObj = { ...a, ...b };
    if (Object.prototype.hasOwnProperty.call(newObj, "__proto__"))
      delete newObj.__proto__;
    for (const key of sharedKeys) {
      if (key === "__proto__")
        continue;
      const sharedValue = mergeValues(a[key], b[key]);
      if (!sharedValue.valid) {
        return {
          valid: false,
          mergeErrorPath: [key, ...sharedValue.mergeErrorPath]
        };
      }
      newObj[key] = sharedValue.data;
    }
    return { valid: true, data: newObj };
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      return { valid: false, mergeErrorPath: [] };
    }
    const newArray = [];
    for (let index = 0; index < a.length; index++) {
      const itemA = a[index];
      const itemB = b[index];
      const sharedValue = mergeValues(itemA, itemB);
      if (!sharedValue.valid) {
        return {
          valid: false,
          mergeErrorPath: [index, ...sharedValue.mergeErrorPath]
        };
      }
      newArray.push(sharedValue.data);
    }
    return { valid: true, data: newArray };
  }
  return { valid: false, mergeErrorPath: [] };
}
function handleIntersectionResults(result2, left, right) {
  const unrecKeys = /* @__PURE__ */ new Map();
  let unrecIssue;
  const keyIssues = /* @__PURE__ */ new Map();
  const collect = (iss, side) => {
    let keys;
    if (iss.code === "unrecognized_keys" && !iss.path?.length) {
      unrecIssue ?? (unrecIssue = iss);
      keys = iss.keys;
    } else if (iss.code === "invalid_key" && iss.origin === "record" && iss.path?.length === 1) {
      const k = String(iss.path[0]);
      if (!keyIssues.has(k))
        keyIssues.set(k, iss);
      keys = [k];
    } else {
      return false;
    }
    for (const k of keys) {
      if (!unrecKeys.has(k))
        unrecKeys.set(k, {});
      unrecKeys.get(k)[side] = true;
    }
    return true;
  };
  for (const iss of left.issues) {
    if (!collect(iss, "l"))
      result2.issues.push(iss);
  }
  for (const iss of right.issues) {
    if (!collect(iss, "r"))
      result2.issues.push(iss);
  }
  const bothKeys = [...unrecKeys].filter(([, f]) => f.l && f.r).map(([k]) => k);
  if (bothKeys.length) {
    const aggregated = unrecIssue ? bothKeys.filter((k) => unrecIssue.keys.includes(k)) : [];
    if (aggregated.length)
      result2.issues.push({ ...unrecIssue, keys: aggregated });
    for (const k of bothKeys) {
      if (!aggregated.includes(k) && keyIssues.has(k))
        result2.issues.push(keyIssues.get(k));
    }
  }
  const merged = mergeValues(left.value, right.value);
  if (!merged.valid) {
    if (aborted(result2))
      return result2;
    throw new Error(`Unmergable intersection. Error path: ${JSON.stringify(merged.mergeErrorPath)}`);
  }
  result2.value = merged.data;
  return result2;
}
var $ZodRecord = /* @__PURE__ */ $constructor("$ZodRecord", (inst, def) => {
  $ZodType.init(inst, def);
  const memo2 = globalConfig.memoizer;
  memo2?.attach(inst);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    if (!isPlainObject(input)) {
      payload.issues.push({
        expected: "record",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    const proms = [];
    const values = def.keyType._zod.values;
    if (values && !def.partial) {
      payload.value = memo2 ? memo2.alloc(inst, payload, {}, ctx) : {};
      const recordKeys = /* @__PURE__ */ new Set();
      for (const key of values) {
        if (typeof key === "string" || typeof key === "number" || typeof key === "symbol") {
          recordKeys.add(typeof key === "number" ? key.toString() : key);
          if (key === "__proto__")
            continue;
          const keyResult = def.keyType._zod.run({ value: key, issues: [] }, ctx);
          if (keyResult instanceof Promise) {
            throw new Error("Async schemas not supported in object keys currently");
          }
          if (keyResult.issues.length) {
            payload.issues.push({
              code: "invalid_key",
              origin: "record",
              issues: keyResult.issues.map((iss) => finalizeIssue(iss, ctx, config())),
              input: key,
              path: [key],
              inst
            });
            continue;
          }
          const outKey = keyResult.value;
          if (outKey === "__proto__")
            continue;
          const result2 = def.valueType._zod.run({ value: input[key], issues: [] }, ctx);
          if (result2 instanceof Promise) {
            proms.push(result2.then((result3) => {
              if (result3.issues.length) {
                payload.issues.push(...prefixIssues(key, result3.issues));
              }
              payload.value[outKey] = result3.value;
            }));
          } else {
            if (result2.issues.length) {
              payload.issues.push(...prefixIssues(key, result2.issues));
            }
            payload.value[outKey] = result2.value;
          }
        }
      }
      let unrecognized;
      for (const key in input) {
        if (!recordKeys.has(key)) {
          if (def.mode === "loose") {
            if (key === "__proto__")
              continue;
            payload.value[key] = input[key];
          } else {
            unrecognized = unrecognized ?? [];
            unrecognized.push(key);
          }
        }
      }
      if (unrecognized && unrecognized.length > 0) {
        payload.issues.push({
          code: "unrecognized_keys",
          input,
          inst,
          keys: unrecognized,
          continue: true
        });
      }
    } else {
      payload.value = memo2 ? memo2.alloc(inst, payload, {}, ctx) : {};
      let unrecognized;
      for (const key of Reflect.ownKeys(input)) {
        if (key === "__proto__")
          continue;
        if (!Object.prototype.propertyIsEnumerable.call(input, key))
          continue;
        let keyResult = def.keyType._zod.run({ value: key, issues: [] }, ctx);
        if (keyResult instanceof Promise) {
          throw new Error("Async schemas not supported in object keys currently");
        }
        const checkNumericKey = typeof key === "string" && number.test(key) && keyResult.issues.length;
        if (checkNumericKey) {
          const retryResult = def.keyType._zod.run({ value: Number(key), issues: [] }, ctx);
          if (retryResult instanceof Promise) {
            throw new Error("Async schemas not supported in object keys currently");
          }
          if (retryResult.issues.length === 0) {
            keyResult = retryResult;
          }
        }
        if (keyResult.issues.length) {
          if (def.mode === "loose") {
            payload.value[key] = input[key];
          } else if (values) {
            unrecognized = unrecognized ?? [];
            unrecognized.push(key);
          } else {
            payload.issues.push({
              code: "invalid_key",
              origin: "record",
              issues: keyResult.issues.map((iss) => finalizeIssue(iss, ctx, config())),
              input: key,
              path: [key],
              inst
            });
          }
          continue;
        }
        const outKey = keyResult.value;
        if (outKey === "__proto__")
          continue;
        const result2 = def.valueType._zod.run({ value: input[key], issues: [] }, ctx);
        if (result2 instanceof Promise) {
          proms.push(result2.then((result3) => {
            if (result3.issues.length) {
              payload.issues.push(...prefixIssues(key, result3.issues));
            }
            payload.value[outKey] = result3.value;
          }));
        } else {
          if (result2.issues.length) {
            payload.issues.push(...prefixIssues(key, result2.issues));
          }
          payload.value[outKey] = result2.value;
        }
      }
      if (unrecognized && unrecognized.length > 0) {
        payload.issues.push({
          code: "unrecognized_keys",
          input,
          inst,
          keys: unrecognized,
          continue: true
        });
      }
    }
    if (proms.length) {
      return Promise.all(proms).then(() => payload);
    }
    return payload;
  };
});
var $ZodEnum = /* @__PURE__ */ $constructor("$ZodEnum", (inst, def) => {
  $ZodType.init(inst, def);
  const values = getEnumValues(def.entries);
  const valuesSet = new Set(values);
  inst._zod.values = valuesSet;
  defineLazyInternal(inst, "pattern", (zod) => {
    const patternValues = getEnumValues(zod.def.entries).filter((k) => propertyKeyTypes.has(typeof k));
    return new RegExp(patternValues.length ? `^(${patternValues.map((o) => escapeRegex(o.toString())).join("|")})$` : "^[^\\s\\S]$");
  });
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (valuesSet.has(input)) {
      return payload;
    }
    payload.issues.push({
      code: "invalid_value",
      values,
      input,
      inst
    });
    return payload;
  };
});
var $ZodLiteral = /* @__PURE__ */ $constructor("$ZodLiteral", (inst, def) => {
  $ZodType.init(inst, def);
  const values = new Set(def.values);
  inst._zod.values = values;
  defineLazyInternal(inst, "pattern", (zod) => {
    const vals = zod.def.values;
    return new RegExp(vals.length ? `^(${vals.map((o) => typeof o === "string" ? escapeRegex(o) : o ? escapeRegex(o.toString()) : String(o)).join("|")})$` : "^[^\\s\\S]$");
  });
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (values.has(input)) {
      return payload;
    }
    payload.issues.push({
      code: "invalid_value",
      values: def.values,
      input,
      inst
    });
    return payload;
  };
});
var $ZodTransform = /* @__PURE__ */ $constructor("$ZodTransform", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "optional";
  globalConfig.memoizer?.guard(inst);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      throw new $ZodEncodeError(inst.constructor.name);
    }
    const _out = def.transform(payload.value, payload);
    if (ctx.async) {
      const output = _out instanceof Promise ? _out : Promise.resolve(_out);
      return output.then((output2) => {
        payload.value = output2;
        return payload;
      });
    }
    if (_out instanceof Promise) {
      throw new $ZodAsyncError();
    }
    payload.value = _out;
    return payload;
  };
});
function handleOptionalResult(payload, result2) {
  payload.value = result2.issues.length ? void 0 : result2.value;
  return payload;
}
var $ZodOptional = /* @__PURE__ */ $constructor("$ZodOptional", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin === "defaulted" ? "defaulted" : "optional");
  inst._zod.optout = "optional";
  defineLazyInternal(inst, "values", (zod) => {
    const values = zod.def.innerType._zod.values;
    return values ? /* @__PURE__ */ new Set([...values, void 0]) : void 0;
  });
  defineLazyInternal(inst, "pattern", (zod) => {
    const pattern = zod.def.innerType._zod.pattern;
    return pattern ? new RegExp(`^(${cleanRegex(pattern.source)})?$`) : void 0;
  });
  inst._zod.parse = (payload, ctx) => {
    if (payload.value === void 0) {
      if (def.innerType._zod.optin !== "defaulted")
        return payload;
      const result2 = def.innerType._zod.run({ value: payload.value, issues: [] }, ctx);
      if (result2 instanceof Promise)
        return result2.then((result3) => handleOptionalResult(payload, result3));
      return handleOptionalResult(payload, result2);
    }
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodExactOptional = /* @__PURE__ */ $constructor("$ZodExactOptional", (inst, def) => {
  $ZodOptional.init(inst, def);
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  defineLazyInternal(inst, "pattern", (zod) => zod.def.innerType._zod.pattern);
  inst._zod.parse = (payload, ctx) => {
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodNullable = /* @__PURE__ */ $constructor("$ZodNullable", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin);
  defineLazyInternal(inst, "optout", (zod) => zod.def.innerType._zod.optout);
  defineLazyInternal(inst, "pattern", (zod) => {
    const pattern = zod.def.innerType._zod.pattern;
    return pattern ? new RegExp(`^(${cleanRegex(pattern.source)}|null)$`) : void 0;
  });
  defineLazyInternal(inst, "values", (zod) => {
    return zod.def.innerType._zod.values ? /* @__PURE__ */ new Set([...zod.def.innerType._zod.values, null]) : void 0;
  });
  inst._zod.parse = (payload, ctx) => {
    if (payload.value === null)
      return payload;
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodDefault = /* @__PURE__ */ $constructor("$ZodDefault", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "defaulted";
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    if (payload.value === void 0) {
      payload.value = def.defaultValue;
      return payload;
    }
    const result2 = def.innerType._zod.run(payload, ctx);
    if (result2 instanceof Promise) {
      return result2.then((result3) => handleDefaultResult(result3, def));
    }
    return handleDefaultResult(result2, def);
  };
});
function handleDefaultResult(payload, def) {
  if (payload.value === void 0) {
    payload.value = def.defaultValue;
  }
  return payload;
}
var $ZodPrefault = /* @__PURE__ */ $constructor("$ZodPrefault", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "defaulted";
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    if (payload.value === void 0) {
      payload.value = def.defaultValue;
    }
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodNonOptional = /* @__PURE__ */ $constructor("$ZodNonOptional", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "values", (zod) => {
    const v = zod.def.innerType._zod.values;
    return v ? new Set([...v].filter((x) => x !== void 0)) : void 0;
  });
  inst._zod.parse = (payload, ctx) => {
    const result2 = def.innerType._zod.run(payload, ctx);
    if (result2 instanceof Promise) {
      return result2.then((result3) => handleNonOptionalResult(result3, inst));
    }
    return handleNonOptionalResult(result2, inst);
  };
});
function handleNonOptionalResult(payload, inst) {
  if (!payload.issues.length && payload.value === void 0) {
    payload.issues.push({
      code: "invalid_type",
      expected: "nonoptional",
      input: payload.value,
      inst
    });
  }
  return payload;
}
function handleCatchResult(payload, result2, def, ctx) {
  if (!result2.issues.length) {
    payload.value = result2.value;
    if (result2.memo)
      payload.memo = true;
    return payload;
  }
  payload.value = def.catchValue({
    ...result2,
    value: payload.value,
    error: {
      issues: result2.issues.map((iss) => finalizeIssue(iss, ctx, config()))
    },
    input: payload.value
  });
  return payload;
}
var $ZodCatch = /* @__PURE__ */ $constructor("$ZodCatch", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin === "defaulted" ? "defaulted" : "optional");
  defineLazyInternal(inst, "optout", (zod) => zod.def.innerType._zod.optout);
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    const result2 = def.innerType._zod.run({ value: payload.value, issues: [] }, ctx);
    if (result2 instanceof Promise) {
      return result2.then((result3) => handleCatchResult(payload, result3, def, ctx));
    }
    return handleCatchResult(payload, result2, def, ctx);
  };
});
var $ZodPipe = /* @__PURE__ */ $constructor("$ZodPipe", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "values", (zod) => zod.def.in._zod.values);
  defineLazyInternal(inst, "optin", (zod) => zod.def.in._zod.optin);
  defineLazyInternal(inst, "optout", (zod) => zod.def.out._zod.optout);
  defineLazyInternal(inst, "propValues", (zod) => zod.def.in._zod.propValues);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      const right = def.out._zod.run(payload, ctx);
      if (right instanceof Promise) {
        return right.then((right2) => handlePipeResult(right2, def.in, ctx));
      }
      return handlePipeResult(right, def.in, ctx);
    }
    const left = def.in._zod.run(payload, ctx);
    if (left instanceof Promise) {
      return left.then((left2) => handlePipeResult(left2, def.out, ctx));
    }
    return handlePipeResult(left, def.out, ctx);
  };
});
function handlePipeResult(left, next, ctx) {
  if (left.issues.some((iss) => iss.code !== "unrecognized_keys")) {
    left.aborted = true;
    return left;
  }
  return next._zod.run({ value: left.value, issues: left.issues }, ctx);
}
var $ZodPreprocess = /* @__PURE__ */ $constructor("$ZodPreprocess", (inst, def) => {
  $ZodPipe.init(inst, def);
});
var $ZodReadonly = /* @__PURE__ */ $constructor("$ZodReadonly", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "propValues", (zod) => zod.def.innerType._zod.propValues);
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType?._zod?.optin);
  defineLazyInternal(inst, "optout", (zod) => zod.def.innerType?._zod?.optout);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    const result2 = def.innerType._zod.run(payload, ctx);
    if (result2 instanceof Promise) {
      return result2.then(handleReadonlyResult);
    }
    return handleReadonlyResult(result2);
  };
});
function handleReadonlyResult(payload) {
  if (!payload.memo)
    payload.value = Object.freeze(payload.value);
  return payload;
}
var $ZodCustom = /* @__PURE__ */ $constructor("$ZodCustom", (inst, def) => {
  $ZodCheck.init(inst, def);
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, _) => {
    return payload;
  };
  inst._zod.check = (payload) => {
    const input = payload.value;
    const r = def.fn(input);
    if (r instanceof Promise) {
      return r.then((r2) => handleRefineResult(r2, payload, input, inst));
    }
    handleRefineResult(r, payload, input, inst);
    return;
  };
});
function handleRefineResult(result2, payload, input, inst) {
  if (!result2) {
    const _iss = {
      code: "custom",
      input,
      inst,
      // incorporates params.error into issue reporting
      path: [...inst._zod.def.path ?? []],
      // incorporates params.error into issue reporting
      continue: !inst._zod.def.abort
      // params: inst._zod.def.params,
    };
    if (inst._zod.def.params)
      _iss.params = inst._zod.def.params;
    payload.issues.push(issue(_iss));
  }
}

// node_modules/.pnpm/zod@4.6.7/node_modules/zod/v4/core/memoizer.js
var $ZodCyclicError = class extends Error {
  constructor() {
    super(`Cannot parse a reference cycle that closes through a transform`);
    this.name = "ZodCyclicError";
  }
};
var STATE = "~memo";
var NO_ISSUES = [];
function isRef(value) {
  return value !== null && typeof value === "object";
}
function cloneIssues(issues) {
  return issues.map((iss) => iss.path ? { ...iss, path: iss.path.slice() } : { ...iss });
}
var recursive = /* @__PURE__ */ new WeakMap();
var NONE = 0;
var ASSUMED = 1;
var PROVEN = 2;
function isRecursive(inst, stack, resolve) {
  const cached2 = recursive.get(inst);
  if (cached2 !== void 0)
    return cached2 ? PROVEN : NONE;
  if (stack.has(inst))
    return PROVEN;
  stack.add(inst);
  let result2 = NONE;
  const check = (child) => {
    if (result2 !== PROVEN && child?._zod) {
      const answer = isRecursive(child, stack, resolve);
      if (answer > result2)
        result2 = answer;
    }
  };
  const shape = (sh, spread) => {
    let answer = NONE;
    for (const key of Reflect.ownKeys(sh)) {
      const desc = Object.getOwnPropertyDescriptor(sh, key);
      if (spread && !desc.enumerable)
        continue;
      const child = desc.get ? ASSUMED : desc.value?._zod ? isRecursive(desc.value, stack, resolve) : NONE;
      if (child > answer)
        answer = child;
    }
    return answer;
  };
  const merge2 = (answer) => {
    if (answer > result2)
      result2 = answer;
  };
  const def = inst._zod.def;
  const kind = def.type;
  switch (kind) {
    case "object": {
      const raw = rawShape(def);
      merge2(raw ? shape(raw, true) : ASSUMED);
      check(def.catchall);
      break;
    }
    case "array":
      check(def.element);
      break;
    case "tuple":
      for (const el of def.items)
        check(el);
      check(def.rest);
      break;
    case "record":
    case "map":
      check(def.keyType);
      check(def.valueType);
      break;
    case "set":
      check(def.valueType);
      break;
    case "union":
      for (const el of def.options)
        check(el);
      break;
    case "intersection":
      check(def.left);
      check(def.right);
      break;
    case "optional":
    case "nullable":
    case "default":
    case "prefault":
    case "catch":
    case "readonly":
    case "nonoptional":
    case "promise":
    case "success":
      check(def.innerType);
      break;
    case "pipe":
      check(def.in);
      check(def.out);
      break;
    case "function":
      check(def.input);
      check(def.output);
      break;
    // `$ZodLazy` caches its inner on the def, so a resolved edge is followed exactly
    case "lazy": {
      const inner = def._cachedInner ?? (resolve ? inst._zod.innerType : void 0);
      merge2(inner ? isRecursive(inner, stack, false) : ASSUMED);
      break;
    }
    // a leaf by choice: `parts` are regex fragments, not data positions
    case "template_literal":
    // leaves
    case "string":
    case "number":
    case "int":
    case "boolean":
    case "bigint":
    case "symbol":
    case "undefined":
    case "null":
    case "void":
    case "never":
    case "any":
    case "unknown":
    case "date":
    case "nan":
    case "enum":
    case "literal":
    case "file":
    case "transform":
    case "custom":
      break;
    default: {
      kind;
      for (const key in def) {
        const desc = Object.getOwnPropertyDescriptor(def, key);
        if (!desc || desc.get)
          continue;
        const value = desc.value;
        if (!value || typeof value !== "object")
          continue;
        if (value._zod)
          check(value);
        else if (Array.isArray(value))
          for (const el of value)
            check(el);
      }
    }
  }
  stack.delete(inst);
  return settle(inst, result2);
}
function settle(inst, answer) {
  if (answer !== ASSUMED)
    recursive.set(inst, answer === PROVEN);
  return answer;
}
function bucketFor(state, inst) {
  let bucket = state.buckets.get(inst);
  if (!bucket) {
    bucket = /* @__PURE__ */ new WeakMap();
    state.buckets.set(inst, bucket);
  }
  return bucket;
}
var handoff;
var open = [];
var memo = {
  alloc(_inst, payload, empty) {
    const bucket = handoff;
    if (!bucket)
      return empty;
    handoff = void 0;
    const entry = { value: empty, issues: null };
    bucket.set(payload.value, entry);
    open.push(entry);
    return empty;
  },
  guard(inst) {
    var _a3;
    (_a3 = inst._zod).deferred ?? (_a3.deferred = []);
    inst._zod.deferred.push(() => {
      const base = inst._zod.parse;
      const wrapped = (payload, ctx) => {
        if (ctx.direction !== "backward" && isBackEdge(ctx, payload.value))
          throw new $ZodCyclicError();
        return base(payload, ctx);
      };
      inst._zod.parse = wrapped;
      if (inst._zod.run === base)
        inst._zod.run = wrapped;
    });
  },
  attach(inst) {
    var _a3;
    let isRecursiveInst;
    let rechecked = false;
    let lastCtx;
    let lastBucket;
    (_a3 = inst._zod).deferred ?? (_a3.deferred = []);
    inst._zod.deferred.push(() => {
      const base = inst._zod.parse;
      const wrapped = (payload, ctx) => {
        if (isRecursiveInst === void 0) {
          const walked = isRecursive(inst, /* @__PURE__ */ new Set(), false);
          if (walked === NONE) {
            inst._zod.parse = base;
            if (inst._zod.run === wrapped)
              inst._zod.run = base;
            return base(payload, ctx);
          }
          if (walked === PROVEN || rechecked)
            isRecursiveInst = true;
          else
            rechecked = true;
        }
        const input = payload.value;
        if (!isRef(input))
          return base(payload, ctx);
        let state = ctx[STATE];
        if (!state) {
          state = { buckets: /* @__PURE__ */ new WeakMap(), backEdges: void 0 };
          ctx[STATE] = state;
        }
        let bucket;
        if (lastCtx === ctx) {
          bucket = lastBucket;
        } else {
          bucket = bucketFor(state, inst);
          lastCtx = ctx;
          lastBucket = bucket;
        }
        const hit = bucket.get(input);
        if (hit) {
          payload.value = hit.value;
          if (hit.issues) {
            if (hit.issues.length)
              payload.issues.push(...cloneIssues(hit.issues));
          } else {
            payload.memo = true;
            state.backEdges ?? (state.backEdges = /* @__PURE__ */ new WeakSet());
            state.backEdges.add(hit.value);
          }
          return payload;
        }
        handoff = bucket;
        const depth = open.length;
        const result2 = base(payload, ctx);
        handoff = void 0;
        const entry = open.length > depth ? open.pop() : void 0;
        if (result2 instanceof Promise) {
          return result2.then((r) => {
            if (entry)
              entry.issues = r.issues.length ? cloneIssues(r.issues) : NO_ISSUES;
            return r;
          });
        }
        if (entry)
          entry.issues = result2.issues.length ? cloneIssues(result2.issues) : NO_ISSUES;
        return result2;
      };
      inst._zod.parse = wrapped;
      if (inst._zod.run === base)
        inst._zod.run = wrapped;
    });
  }
};
function memoizer() {
  return memo;
}
function isBackEdge(ctx, value) {
  const backEdges = ctx[STATE]?.backEdges;
  return backEdges !== void 0 && isRef(value) && backEdges.has(value);
}

// node_modules/.pnpm/zod@4.6.7/node_modules/zod/v4/locales/en.js
var error = () => {
  const Sizable = {
    string: { unit: "characters", verb: "to have" },
    file: { unit: "bytes", verb: "to have" },
    array: { unit: "items", verb: "to have" },
    set: { unit: "items", verb: "to have" },
    map: { unit: "entries", verb: "to have" }
  };
  function getSizing(origin) {
    return Sizable[origin] ?? null;
  }
  const FormatDictionary = {
    regex: "input",
    email: "email address",
    url: "URL",
    emoji: "emoji",
    uuid: "UUID",
    uuidv4: "UUIDv4",
    uuidv6: "UUIDv6",
    nanoid: "nanoid",
    guid: "GUID",
    cuid: "cuid",
    cuid2: "cuid2",
    ulid: "ULID",
    xid: "XID",
    ksuid: "KSUID",
    datetime: "ISO datetime",
    date: "ISO date",
    time: "ISO time",
    duration: "ISO duration",
    ipv4: "IPv4 address",
    ipv6: "IPv6 address",
    mac: "MAC address",
    cidrv4: "IPv4 range",
    cidrv6: "IPv6 range",
    base64: "base64-encoded string",
    base64url: "base64url-encoded string",
    json_string: "JSON string",
    e164: "E.164 number",
    currency_code: "currency code",
    credit_card: "credit card number",
    iban: "IBAN",
    jwt: "JWT",
    template_literal: "input"
  };
  const TypeDictionary = {
    // Compatibility: "nan" -> "NaN" for display
    nan: "NaN"
    // All other type names omitted - they fall back to raw values via ?? operator
  };
  function getTypeName(type, input) {
    if (type === "number" && typeof input === "number" && !Number.isFinite(input)) {
      return String(input);
    }
    return TypeDictionary[type] ?? type;
  }
  return (issue2) => {
    switch (issue2.code) {
      case "invalid_type": {
        const expected = getTypeName(issue2.expected);
        const receivedType = parsedType(issue2.input);
        const received3 = getTypeName(receivedType, issue2.input);
        return `Invalid input: expected ${expected}, received ${received3}`;
      }
      case "invalid_value":
        if (issue2.values.length === 1)
          return `Invalid input: expected ${stringifyPrimitive(issue2.values[0])}`;
        return `Invalid option: expected one of ${joinValues(issue2.values, "|")}`;
      case "too_big": {
        const adj = issue2.exact ? "exactly " : issue2.inclusive ? "<=" : "<";
        const sizing = getSizing(issue2.origin);
        if (sizing)
          return `Too big: expected ${issue2.origin ?? "value"} to have ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "elements"}`;
        return `Too big: expected ${issue2.origin ?? "value"} to be ${adj}${issue2.maximum.toString()}`;
      }
      case "too_small": {
        const adj = issue2.exact ? "exactly " : issue2.inclusive ? ">=" : ">";
        const sizing = getSizing(issue2.origin);
        if (sizing) {
          return `Too small: expected ${issue2.origin} to have ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
        }
        return `Too small: expected ${issue2.origin} to be ${adj}${issue2.minimum.toString()}`;
      }
      case "invalid_format": {
        const _issue = issue2;
        if (_issue.format === "starts_with") {
          return `Invalid string: must start with "${_issue.prefix}"`;
        }
        if (_issue.format === "ends_with")
          return `Invalid string: must end with "${_issue.suffix}"`;
        if (_issue.format === "includes")
          return `Invalid string: must include "${_issue.includes}"`;
        if (_issue.format === "regex")
          return `Invalid string: must match pattern ${_issue.pattern}`;
        return `Invalid ${FormatDictionary[_issue.format] ?? issue2.format}`;
      }
      case "not_multiple_of":
        return `Invalid number: must be a multiple of ${issue2.divisor}`;
      case "unrecognized_keys":
        return `Unrecognized key${issue2.keys.length > 1 ? "s" : ""}: ${joinValues(issue2.keys, ", ")}`;
      case "invalid_key":
        return `Invalid key in ${issue2.origin}`;
      case "invalid_union":
        if (issue2.options && Array.isArray(issue2.options) && issue2.options.length > 0) {
          const opts = issue2.options.map((o) => `'${o}'`).join(" | ");
          return `Invalid discriminator value. Expected ${opts}`;
        }
        if (issue2.inclusive === false) {
          return "Invalid input: more than one option matched";
        }
        return "Invalid input";
      case "invalid_element":
        return `Invalid value in ${issue2.origin}`;
      default:
        return `Invalid input`;
    }
  };
};
function en_default() {
  return {
    localeError: error()
  };
}

// node_modules/.pnpm/zod@4.6.7/node_modules/zod/v4/core/registries.js
var _a2;
var $ZodRegistry = class {
  constructor() {
    this._map = /* @__PURE__ */ new WeakMap();
    this._idmap = /* @__PURE__ */ new Map();
  }
  add(schema, ..._meta) {
    const meta2 = _meta[0];
    this._map.set(schema, meta2);
    if (meta2 && typeof meta2 === "object" && "id" in meta2) {
      this._idmap.set(meta2.id, schema);
    }
    return this;
  }
  clear() {
    this._map = /* @__PURE__ */ new WeakMap();
    this._idmap = /* @__PURE__ */ new Map();
    return this;
  }
  remove(schema) {
    const meta2 = this._map.get(schema);
    if (meta2 && typeof meta2 === "object" && "id" in meta2) {
      this._idmap.delete(meta2.id);
    }
    this._map.delete(schema);
    return this;
  }
  get(schema) {
    const p = schema._zod.parent;
    if (p) {
      const pm = { ...this.get(p) ?? {} };
      delete pm.id;
      const f = { ...pm, ...this._map.get(schema) };
      return Object.keys(f).length ? f : void 0;
    }
    return this._map.get(schema);
  }
  has(schema) {
    return this._map.has(schema);
  }
};
function registry() {
  return new $ZodRegistry();
}
(_a2 = globalThis).__zod_globalRegistry ?? (_a2.__zod_globalRegistry = registry());
var globalRegistry = globalThis.__zod_globalRegistry;

// node_modules/.pnpm/zod@4.6.7/node_modules/zod/v4/core/api.js
function snapshotChecks(def) {
  if (def.checks)
    def.checks = [...def.checks];
  return def;
}
// @__NO_SIDE_EFFECTS__
function _string(Class2, params) {
  return new Class2(snapshotChecks({ type: "string", ...normalizeParams(params) }));
}
// @__NO_SIDE_EFFECTS__
function _email(Class2, params) {
  return new Class2({
    type: "string",
    format: "email",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _guid(Class2, params) {
  return new Class2({
    type: "string",
    format: "guid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uuid(Class2, params) {
  return new Class2({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uuidv4(Class2, params) {
  return new Class2({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v4",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uuidv6(Class2, params) {
  return new Class2({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v6",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uuidv7(Class2, params) {
  return new Class2({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v7",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _url(Class2, params) {
  return new Class2({
    type: "string",
    format: "url",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _emoji2(Class2, params) {
  return new Class2({
    type: "string",
    format: "emoji",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _nanoid(Class2, params) {
  return new Class2({
    type: "string",
    format: "nanoid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _cuid(Class2, params) {
  return new Class2({
    type: "string",
    format: "cuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _cuid2(Class2, params) {
  return new Class2({
    type: "string",
    format: "cuid2",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _ulid(Class2, params) {
  return new Class2({
    type: "string",
    format: "ulid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _xid(Class2, params) {
  return new Class2({
    type: "string",
    format: "xid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _ksuid(Class2, params) {
  return new Class2({
    type: "string",
    format: "ksuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _ipv4(Class2, params) {
  return new Class2({
    type: "string",
    format: "ipv4",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _ipv6(Class2, params) {
  return new Class2({
    type: "string",
    format: "ipv6",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _cidrv4(Class2, params) {
  return new Class2({
    type: "string",
    format: "cidrv4",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _cidrv6(Class2, params) {
  return new Class2({
    type: "string",
    format: "cidrv6",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _base64(Class2, params) {
  return new Class2({
    type: "string",
    format: "base64",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _base64url(Class2, params) {
  return new Class2({
    type: "string",
    format: "base64url",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _e164(Class2, params) {
  return new Class2({
    type: "string",
    format: "e164",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _jwt(Class2, params) {
  return new Class2({
    type: "string",
    format: "jwt",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _isoDateTime(Class2, params) {
  return new Class2({
    type: "string",
    format: "datetime",
    check: "string_format",
    offset: false,
    local: false,
    precision: null,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _isoDate(Class2, params) {
  return new Class2({
    type: "string",
    format: "date",
    check: "string_format",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _isoTime(Class2, params) {
  return new Class2({
    type: "string",
    format: "time",
    check: "string_format",
    precision: null,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _isoDuration(Class2, params) {
  return new Class2({
    type: "string",
    format: "duration",
    check: "string_format",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _number(Class2, params) {
  return new Class2(snapshotChecks({ type: "number", checks: [], ...normalizeParams(params) }));
}
// @__NO_SIDE_EFFECTS__
function _int(Class2, params) {
  return new Class2({
    type: "number",
    check: "number_format",
    abort: false,
    format: "safeint",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _boolean(Class2, params) {
  return new Class2({
    type: "boolean",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _null2(Class2, params) {
  return new Class2({
    type: "null",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _unknown(Class2) {
  return new Class2({
    type: "unknown"
  });
}
// @__NO_SIDE_EFFECTS__
function _never(Class2, params) {
  return new Class2({
    type: "never",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _lt(value, params) {
  return new $ZodCheckLessThan({
    check: "less_than",
    ...normalizeParams(params),
    value,
    inclusive: false
  });
}
// @__NO_SIDE_EFFECTS__
function _lte(value, params) {
  return new $ZodCheckLessThan({
    check: "less_than",
    ...normalizeParams(params),
    value,
    inclusive: true
  });
}
// @__NO_SIDE_EFFECTS__
function _gt(value, params) {
  return new $ZodCheckGreaterThan({
    check: "greater_than",
    ...normalizeParams(params),
    value,
    inclusive: false
  });
}
// @__NO_SIDE_EFFECTS__
function _gte(value, params) {
  return new $ZodCheckGreaterThan({
    check: "greater_than",
    ...normalizeParams(params),
    value,
    inclusive: true
  });
}
// @__NO_SIDE_EFFECTS__
function _multipleOf(value, params) {
  return new $ZodCheckMultipleOf({
    check: "multiple_of",
    ...normalizeParams(params),
    value
  });
}
// @__NO_SIDE_EFFECTS__
function _maxLength(maximum, params) {
  const ch = new $ZodCheckMaxLength({
    check: "max_length",
    ...normalizeParams(params),
    maximum
  });
  return ch;
}
// @__NO_SIDE_EFFECTS__
function _minLength(minimum, params) {
  return new $ZodCheckMinLength({
    check: "min_length",
    ...normalizeParams(params),
    minimum
  });
}
// @__NO_SIDE_EFFECTS__
function _length(length, params) {
  return new $ZodCheckLengthEquals({
    check: "length_equals",
    ...normalizeParams(params),
    length
  });
}
// @__NO_SIDE_EFFECTS__
function _regex(pattern, params) {
  return new $ZodCheckRegex({
    check: "string_format",
    format: "regex",
    ...normalizeParams(params),
    pattern
  });
}
// @__NO_SIDE_EFFECTS__
function _lowercase(params) {
  return new $ZodCheckLowerCase({
    check: "string_format",
    format: "lowercase",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uppercase(params) {
  return new $ZodCheckUpperCase({
    check: "string_format",
    format: "uppercase",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _includes(includes, params) {
  return new $ZodCheckIncludes({
    check: "string_format",
    format: "includes",
    ...normalizeParams(params),
    includes
  });
}
// @__NO_SIDE_EFFECTS__
function _startsWith(prefix, params) {
  return new $ZodCheckStartsWith({
    check: "string_format",
    format: "starts_with",
    ...normalizeParams(params),
    prefix
  });
}
// @__NO_SIDE_EFFECTS__
function _endsWith(suffix, params) {
  return new $ZodCheckEndsWith({
    check: "string_format",
    format: "ends_with",
    ...normalizeParams(params),
    suffix
  });
}
// @__NO_SIDE_EFFECTS__
function _overwrite(tx) {
  return new $ZodCheckOverwrite({
    check: "overwrite",
    tx
  });
}
// @__NO_SIDE_EFFECTS__
function _normalize(form) {
  return /* @__PURE__ */ _overwrite((input) => input.normalize(form));
}
// @__NO_SIDE_EFFECTS__
function _trim() {
  return /* @__PURE__ */ _overwrite((input) => input.trim());
}
// @__NO_SIDE_EFFECTS__
function _toLowerCase() {
  return /* @__PURE__ */ _overwrite((input) => input.toLowerCase());
}
// @__NO_SIDE_EFFECTS__
function _toUpperCase() {
  return /* @__PURE__ */ _overwrite((input) => input.toUpperCase());
}
// @__NO_SIDE_EFFECTS__
function _slugify() {
  return /* @__PURE__ */ _overwrite((input) => slugify(input));
}
// @__NO_SIDE_EFFECTS__
function _array(Class2, element, params) {
  return new Class2({
    type: "array",
    element,
    // get element() {
    //   return element;
    // },
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _refine(Class2, fn, _params) {
  const schema = new Class2({
    type: "custom",
    check: "custom",
    fn,
    ...normalizeParams(_params)
  });
  return schema;
}
// @__NO_SIDE_EFFECTS__
function _superRefine(fn, params) {
  const ch = /* @__PURE__ */ _check((payload) => {
    payload.addIssue = (issue2) => {
      if (typeof issue2 === "string") {
        payload.issues.push(issue(issue2, payload.value, ch._zod.def));
      } else {
        const _issue = issue2;
        if (_issue.fatal)
          _issue.continue = false;
        _issue.code ?? (_issue.code = "custom");
        if (!("input" in _issue))
          _issue.input = payload.value;
        _issue.inst ?? (_issue.inst = ch);
        _issue.continue ?? (_issue.continue = !ch._zod.def.abort);
        payload.issues.push(issue(_issue));
      }
    };
    return fn(payload.value, payload);
  }, params);
  return ch;
}
// @__NO_SIDE_EFFECTS__
function _check(fn, params) {
  const ch = new $ZodCheck({
    check: "custom",
    ...normalizeParams(params)
  });
  ch._zod.check = fn;
  return ch;
}

// node_modules/.pnpm/zod@4.6.7/node_modules/zod/v4/core/to-json-schema.js
function assignProps(target, ...sources) {
  for (const source of sources) {
    for (const key of Reflect.ownKeys(source)) {
      if (Object.prototype.propertyIsEnumerable.call(source, key)) {
        assignProp(target, key, source[key]);
      }
    }
  }
  return target;
}
function initializeContext(params) {
  let target = params?.target ?? "draft-2020-12";
  if (target === "draft-4")
    target = "draft-04";
  if (target === "draft-7")
    target = "draft-07";
  return {
    processors: params.processors ?? {},
    metadataRegistry: params?.metadata ?? globalRegistry,
    target,
    unrepresentable: params?.unrepresentable ?? "throw",
    override: params?.override ?? (() => {
    }),
    io: params?.io ?? "output",
    counter: 0,
    seen: /* @__PURE__ */ new Map(),
    sharedDefsExtractedFor: void 0,
    sharedEmitDoneFor: void 0,
    cycles: params?.cycles ?? "ref",
    reused: params?.reused ?? "inline",
    intersections: [],
    deferred: [],
    external: params?.external ?? void 0
  };
}
function handleUnrepresentable(schema, ctx, json, params, message) {
  const result2 = typeof ctx.unrepresentable === "function" ? ctx.unrepresentable({ zodSchema: schema, path: params.path, message }) : ctx.unrepresentable;
  if (result2 === "any")
    return false;
  if (result2 === void 0 || result2 === "throw")
    throw new Error(message);
  Object.assign(json, result2);
  return true;
}
function processSchema(schema, ctx, _params = { path: [], schemaPath: [] }) {
  var _a3;
  const def = schema._zod.def;
  const seen = ctx.seen.get(schema);
  if (seen) {
    seen.count++;
    const isCycle = _params.schemaPath.includes(schema);
    if (isCycle) {
      seen.cycle = _params.path;
    }
    return seen.schema;
  }
  const result2 = { schema: {}, count: 1, cycle: void 0, path: _params.path };
  ctx.seen.set(schema, result2);
  ctx.sharedDefsExtractedFor = void 0;
  ctx.sharedEmitDoneFor = void 0;
  const overrideSchema = schema._zod.toJSONSchema?.();
  if (overrideSchema) {
    result2.schema = overrideSchema;
  } else {
    const params = {
      ..._params,
      schemaPath: [..._params.schemaPath, schema],
      path: _params.path
    };
    if (schema._zod.processJSONSchema) {
      schema._zod.processJSONSchema(ctx, result2.schema, params);
    } else {
      const _json = result2.schema;
      const processor = ctx.processors[def.type];
      if (!processor) {
        throw new Error(`[toJSONSchema]: Non-representable type encountered: ${def.type}`);
      }
      processor(schema, ctx, _json, params);
    }
    const parent = schema._zod.parent;
    if (parent) {
      if (!result2.ref)
        result2.ref = parent;
      processSchema(parent, ctx, params);
      ctx.seen.get(parent).isParent = true;
    }
  }
  const meta2 = ctx.metadataRegistry.get(schema);
  if (meta2)
    assignProps(result2.schema, meta2);
  if (ctx.io === "input" && isTransforming(schema)) {
    delete result2.schema.examples;
    delete result2.schema.default;
  }
  if (ctx.io === "input" && "_prefault" in result2.schema)
    (_a3 = result2.schema).default ?? (_a3.default = result2.schema._prefault);
  delete result2.schema._prefault;
  const _result = ctx.seen.get(schema);
  return _result.schema;
}
function encodeJSONPointerSegment(segment) {
  return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}
function extractDefs(ctx, schema) {
  const root = ctx.seen.get(schema);
  if (!root)
    throw new Error("Unprocessed schema. This is a bug in Zod.");
  if (ctx.external && ctx.sharedDefsExtractedFor === ctx.external)
    return;
  const idToSchema = /* @__PURE__ */ new Map();
  for (const entry of ctx.seen.entries()) {
    const id = ctx.metadataRegistry.get(entry[0])?.id;
    if (id) {
      const existing = idToSchema.get(id);
      if (existing && existing !== entry[0]) {
        throw new Error(`Duplicate schema id "${id}" detected during JSON Schema conversion. Two different schemas cannot share the same id when converted together.`);
      }
      idToSchema.set(id, entry[0]);
    }
  }
  const makeURI = (entry) => {
    const defsSegment = ctx.target === "draft-2020-12" ? "$defs" : "definitions";
    if (ctx.external) {
      const externalId = ctx.external.registry.get(entry[0])?.id;
      const uriGenerator = ctx.external.uri ?? ((id2) => id2);
      if (externalId) {
        return { ref: uriGenerator(externalId) };
      }
      const id = entry[1].defId ?? entry[1].schema.id ?? `schema${ctx.counter++}`;
      entry[1].defId = id;
      return { defId: id, ref: `${uriGenerator("__shared")}#/${defsSegment}/${encodeJSONPointerSegment(id)}` };
    }
    const uriPrefix = `#`;
    const defUriPrefix = `${uriPrefix}/${defsSegment}/`;
    if (entry[1] === root && !entry[1].schema.id) {
      return { ref: uriPrefix };
    }
    const defId = entry[1].schema.id ?? `__schema${ctx.counter++}`;
    return { defId, ref: defUriPrefix + encodeJSONPointerSegment(defId) };
  };
  const extractToDef = (entry) => {
    if (entry[1].schema.$ref) {
      return;
    }
    const seen = entry[1];
    const { ref, defId } = makeURI(entry);
    seen.def = { ...seen.schema };
    if (defId)
      seen.defId = defId;
    const schema2 = seen.schema;
    for (const key in schema2) {
      delete schema2[key];
    }
    schema2.$ref = ref;
  };
  if (ctx.cycles === "throw") {
    for (const entry of ctx.seen.entries()) {
      const seen = entry[1];
      if (seen.cycle) {
        throw new Error(`Cycle detected: #/${seen.cycle?.join("/")}/<root>

Set the \`cycles\` parameter to \`"ref"\` to resolve cyclical schemas with defs.`);
      }
    }
  }
  for (const entry of ctx.seen.entries()) {
    const seen = entry[1];
    if (schema === entry[0]) {
      extractToDef(entry);
      continue;
    }
    if (ctx.external) {
      const ext = ctx.external.registry.get(entry[0])?.id;
      if (schema !== entry[0] && ext) {
        extractToDef(entry);
        continue;
      }
    }
    const id = ctx.metadataRegistry.get(entry[0])?.id;
    if (id) {
      extractToDef(entry);
      continue;
    }
    if (seen.cycle) {
      extractToDef(entry);
      continue;
    }
    if (seen.count > 1) {
      if (ctx.reused === "ref") {
        extractToDef(entry);
      }
    }
  }
  if (ctx.external)
    ctx.sharedDefsExtractedFor = ctx.external;
}
function compactTypeUnion(schema) {
  const options = schema.anyOf;
  if (!Array.isArray(options) || options.length === 0 || schema.type !== void 0)
    return;
  const types = [];
  for (const option of options) {
    if (!option || typeof option !== "object")
      return;
    compactTypeUnion(option);
    const keys = Object.keys(option);
    if (keys.length !== 1 || keys[0] !== "type")
      return;
    const type = option.type;
    for (const member of Array.isArray(type) ? type : [type]) {
      if (typeof member !== "string")
        return;
      if (!types.includes(member))
        types.push(member);
    }
  }
  delete schema.anyOf;
  schema.type = types.length === 1 ? types[0] : types;
}
var FOLDABLE_KEYS = /* @__PURE__ */ new Set(["type", "properties", "required", "additionalProperties"]);
var UNION_KEYS = ["oneOf", "anyOf"];
function undeclaredConstraint(member) {
  const extra = member.additionalProperties;
  if (extra === void 0 || extra === false || typeof extra !== "object" || extra === null)
    return null;
  return Object.keys(extra).length ? extra : null;
}
function foldObjects(members2) {
  const objects = [];
  for (const member of members2) {
    if (typeof member !== "object" || member.type !== "object")
      return null;
    for (const key in member) {
      if (!FOLDABLE_KEYS.has(key))
        return null;
    }
    objects.push(member);
  }
  const properties = {};
  const required2 = /* @__PURE__ */ new Set();
  for (const object2 of objects) {
    for (const key in object2.properties) {
      if (Object.prototype.hasOwnProperty.call(properties, key))
        continue;
      const parts = [];
      for (const other of objects) {
        const part = other.properties?.[key] ?? undeclaredConstraint(other);
        if (part === null || part === void 0)
          continue;
        if (!parts.some((seen) => JSON.stringify(seen) === JSON.stringify(part)))
          parts.push(part);
      }
      const merged = parts.length === 1 ? parts[0] : foldObjects(parts) ?? { allOf: parts };
      assignProp(properties, key, merged);
    }
    for (const key of object2.required ?? [])
      required2.add(key);
  }
  const folded = { type: "object", properties };
  if (required2.size)
    folded.required = [...required2];
  if (objects.every((object2) => object2.additionalProperties === false)) {
    folded.additionalProperties = false;
  } else {
    const constraints = [];
    for (const object2 of objects) {
      const constraint = undeclaredConstraint(object2);
      if (constraint && !constraints.some((seen) => JSON.stringify(seen) === JSON.stringify(constraint)))
        constraints.push(constraint);
    }
    if (constraints.length === 1)
      folded.additionalProperties = constraints[0];
    else if (constraints.length > 1)
      folded.additionalProperties = { allOf: constraints };
  }
  return folded;
}
function foldIntersection(json) {
  const allOf = json.allOf;
  if (!Array.isArray(allOf) || allOf.length < 2)
    return;
  for (const key of FOLDABLE_KEYS)
    if (key in json)
      return;
  const unions = allOf.filter((m) => UNION_KEYS.some((k) => Array.isArray(m[k])));
  let folded = null;
  if (!unions.length) {
    folded = foldObjects(allOf);
  } else {
    const union2 = unions[0];
    const keyword = UNION_KEYS.find((k) => Array.isArray(union2[k]));
    if (Object.keys(union2).length !== 1)
      return;
    const rest = allOf.filter((m) => m !== union2);
    const branches = union2[keyword].map((branch) => foldObjects([...rest, branch]));
    if (branches.some((b) => !b))
      return;
    folded = { [keyword]: branches };
  }
  if (!folded)
    return;
  delete json.allOf;
  assignProps(json, folded);
}
function finalize(ctx, schema) {
  const root = ctx.seen.get(schema);
  if (!root)
    throw new Error("Unprocessed schema. This is a bug in Zod.");
  const flattenRef = (zodSchema) => {
    const seen = ctx.seen.get(zodSchema);
    if (seen.ref === null)
      return;
    const schema2 = seen.def ?? seen.schema;
    const _cached = { ...schema2 };
    const ref = seen.ref;
    seen.ref = null;
    if (ref) {
      flattenRef(ref);
      const refSeen = ctx.seen.get(ref);
      const refSchema = refSeen.schema;
      if (refSchema.$ref && (ctx.target === "draft-07" || ctx.target === "draft-04" || ctx.target === "openapi-3.0")) {
        schema2.allOf = schema2.allOf ?? [];
        schema2.allOf.push(refSchema);
      } else {
        assignProps(schema2, refSchema);
      }
      assignProps(schema2, _cached);
      const isParentRef = zodSchema._zod.parent === ref;
      if (isParentRef) {
        for (const key in schema2) {
          if (key === "$ref" || key === "allOf")
            continue;
          if (!(key in _cached)) {
            delete schema2[key];
          }
        }
      }
      if (refSchema.$ref && refSeen.def) {
        for (const key in schema2) {
          if (key === "$ref" || key === "allOf")
            continue;
          if (key in refSeen.def && JSON.stringify(schema2[key]) === JSON.stringify(refSeen.def[key])) {
            delete schema2[key];
          }
        }
      }
    }
    const parent = zodSchema._zod.parent;
    if (parent && parent !== ref) {
      flattenRef(parent);
      const parentSeen = ctx.seen.get(parent);
      if (parentSeen?.schema.$ref) {
        schema2.$ref = parentSeen.schema.$ref;
        if (parentSeen.def) {
          for (const key in schema2) {
            if (key === "$ref" || key === "allOf")
              continue;
            if (key in parentSeen.def && JSON.stringify(schema2[key]) === JSON.stringify(parentSeen.def[key])) {
              delete schema2[key];
            }
          }
        }
      }
    }
    ctx.override({
      zodSchema,
      jsonSchema: schema2,
      path: seen.path ?? []
    });
  };
  if (!ctx.external || ctx.sharedEmitDoneFor !== ctx.external) {
    for (const entry of [...ctx.seen.entries()].reverse()) {
      flattenRef(entry[0]);
    }
    if (ctx.target !== "openapi-3.0") {
      for (const entry of ctx.seen.entries()) {
        compactTypeUnion(entry[1].def ?? entry[1].schema);
      }
    }
    for (const rewrite of ctx.deferred)
      rewrite();
    if (ctx.intersections.length) {
      const carriers = /* @__PURE__ */ new Map();
      for (const seen of ctx.seen.values()) {
        for (const json of [seen.schema, seen.def]) {
          const allOf = json?.allOf;
          if (!Array.isArray(allOf))
            continue;
          const existing = carriers.get(allOf);
          if (existing)
            existing.push(json);
          else
            carriers.set(allOf, [json]);
        }
      }
      for (const allOf of ctx.intersections) {
        for (const json of carriers.get(allOf) ?? [])
          foldIntersection(json);
      }
    }
  }
  const result2 = {};
  if (ctx.target === "draft-2020-12") {
    result2.$schema = "https://json-schema.org/draft/2020-12/schema";
  } else if (ctx.target === "draft-07") {
    result2.$schema = "http://json-schema.org/draft-07/schema#";
  } else if (ctx.target === "draft-04") {
    result2.$schema = "http://json-schema.org/draft-04/schema#";
  } else if (ctx.target === "openapi-3.0") {
  } else {
  }
  if (ctx.external?.uri) {
    const id = ctx.external.registry.get(schema)?.id;
    if (!id)
      throw new Error("Schema is missing an `id` property");
    result2.$id = ctx.external.uri(id);
  }
  assignProps(result2, root.defId ? root.schema : root.def ?? root.schema);
  const rootMetaId = ctx.metadataRegistry.get(schema)?.id;
  if (rootMetaId !== void 0 && result2.id === rootMetaId)
    delete result2.id;
  const defs = ctx.external?.defs ?? {};
  if (!ctx.external || ctx.sharedEmitDoneFor !== ctx.external) {
    for (const entry of ctx.seen.entries()) {
      const seen = entry[1];
      if (seen.def && seen.defId) {
        if (seen.def.id === seen.defId)
          delete seen.def.id;
        assignProp(defs, seen.defId, seen.def);
      }
    }
  }
  if (ctx.external)
    ctx.sharedEmitDoneFor = ctx.external;
  if (ctx.external) {
  } else {
    if (Object.keys(defs).length > 0) {
      if (ctx.target === "draft-2020-12") {
        result2.$defs = defs;
      } else {
        result2.definitions = defs;
      }
    }
  }
  try {
    const finalized = JSON.parse(JSON.stringify(result2));
    Object.defineProperty(finalized, "~standard", {
      value: {
        ...schema["~standard"],
        jsonSchema: {
          input: createStandardJSONSchemaMethod(schema, "input", ctx.processors),
          output: createStandardJSONSchemaMethod(schema, "output", ctx.processors)
        }
      },
      enumerable: false,
      writable: false
    });
    return finalized;
  } catch (_err) {
    throw new Error("Error converting schema to JSON.");
  }
}
function isTransforming(_schema, _ctx) {
  const ctx = _ctx ?? { seen: /* @__PURE__ */ new Set() };
  if (ctx.seen.has(_schema))
    return false;
  ctx.seen.add(_schema);
  const def = _schema._zod.def;
  if (def.type === "transform")
    return true;
  if (def.type === "array")
    return isTransforming(def.element, ctx);
  if (def.type === "set")
    return isTransforming(def.valueType, ctx);
  if (def.type === "lazy")
    return isTransforming(def.getter(), ctx);
  if (def.type === "promise" || def.type === "optional" || def.type === "nonoptional" || def.type === "nullable" || def.type === "readonly" || def.type === "default" || def.type === "prefault" || def.type === "catch") {
    return isTransforming(def.innerType, ctx);
  }
  if (def.type === "intersection") {
    return isTransforming(def.left, ctx) || isTransforming(def.right, ctx);
  }
  if (def.type === "record" || def.type === "map") {
    return isTransforming(def.keyType, ctx) || isTransforming(def.valueType, ctx);
  }
  if (def.type === "pipe") {
    if (_schema._zod.traits.has("$ZodCodec"))
      return true;
    return isTransforming(def.in, ctx) || isTransforming(def.out, ctx);
  }
  if (def.type === "object") {
    for (const key in def.shape) {
      if (isTransforming(def.shape[key], ctx))
        return true;
    }
    return false;
  }
  if (def.type === "union") {
    for (const option of def.options) {
      if (isTransforming(option, ctx))
        return true;
    }
    return false;
  }
  if (def.type === "tuple") {
    for (const item of def.items) {
      if (isTransforming(item, ctx))
        return true;
    }
    if (def.rest && isTransforming(def.rest, ctx))
      return true;
    return false;
  }
  return false;
}
var createToJSONSchemaMethod = (schema, processors = {}) => (params) => {
  const ctx = initializeContext({ ...params, processors });
  processSchema(schema, ctx);
  extractDefs(ctx, schema);
  return finalize(ctx, schema);
};
var createStandardJSONSchemaMethod = (schema, io, processors = {}) => (params) => {
  const { libraryOptions, target } = params ?? {};
  const ctx = initializeContext({ ...libraryOptions ?? {}, target, io, processors });
  processSchema(schema, ctx);
  extractDefs(ctx, schema);
  return finalize(ctx, schema);
};

// node_modules/.pnpm/zod@4.6.7/node_modules/zod/v4/core/json-schema-processors.js
var narrowMin = (agg, key, value) => {
  if (agg[key] === void 0 || value > agg[key])
    agg[key] = value;
};
var narrowMax = (agg, key, value) => {
  if (agg[key] === void 0 || value < agg[key])
    agg[key] = value;
};
var narrowBoth = (agg, value) => {
  narrowMin(agg, "minimum", value);
  narrowMax(agg, "maximum", value);
};
var addDivisor = (agg, value) => {
  agg.multipleOf ?? (agg.multipleOf = []);
  if (!agg.multipleOf.includes(value))
    agg.multipleOf.push(value);
};
var addPattern = (agg, pattern) => {
  agg.patterns ?? (agg.patterns = /* @__PURE__ */ new Set());
  agg.patterns.add(pattern);
};
var intersectMime = (agg, mime) => {
  agg.mime = agg.mime ? agg.mime.filter((m) => mime.includes(m)) : [...mime];
};
var setFormat = (agg, format) => {
  agg.format = format;
  if (format.includes("int"))
    agg.isInt = true;
};
var minContributor = (agg, def) => narrowMin(agg, "minimum", def.minimum);
var maxContributor = (agg, def) => narrowMax(agg, "maximum", def.maximum);
var formatContributor = (ranges) => (agg, def) => {
  setFormat(agg, def.format);
  const [minimum, maximum] = ranges[def.format];
  narrowMin(agg, "minimum", minimum);
  narrowMax(agg, "maximum", maximum);
};
var contributors = {
  greater_than: (agg, def) => narrowMin(agg, def.inclusive ? "minimum" : "exclusiveMinimum", def.value),
  less_than: (agg, def) => narrowMax(agg, def.inclusive ? "maximum" : "exclusiveMaximum", def.value),
  multiple_of: (agg, def) => addDivisor(agg, def.value),
  number_format: formatContributor(NUMBER_FORMAT_RANGES),
  bigint_format: formatContributor(BIGINT_FORMAT_RANGES),
  min_length: minContributor,
  max_length: maxContributor,
  length_equals: (agg, def) => narrowBoth(agg, def.length),
  min_size: minContributor,
  max_size: maxContributor,
  size_equals: (agg, def) => narrowBoth(agg, def.size),
  string_format: (agg, def) => {
    setFormat(agg, def.format);
    if (def.pattern)
      addPattern(agg, def.pattern);
    if (def.format === "base64" || def.format === "base64url")
      agg.contentEncoding = def.format;
    if (def.local || def.precision === -1)
      agg.laxFormat = true;
  },
  mime_type: (agg, def) => intersectMime(agg, def.mime)
};
function aggregateChecks(schema) {
  const agg = {};
  const def = schema._zod.def;
  const list = schema._zod.traits.has("$ZodCheck") ? [schema, ...def.checks ?? []] : def.checks ?? [];
  for (const ch of list)
    contributors[ch._zod.def.check]?.(agg, ch._zod.def);
  const bag = schema._zod.bag;
  if (bag.minimum !== void 0)
    narrowMin(agg, "minimum", bag.minimum);
  if (bag.exclusiveMinimum !== void 0)
    narrowMin(agg, "exclusiveMinimum", bag.exclusiveMinimum);
  if (bag.maximum !== void 0)
    narrowMax(agg, "maximum", bag.maximum);
  if (bag.exclusiveMaximum !== void 0)
    narrowMax(agg, "exclusiveMaximum", bag.exclusiveMaximum);
  if (bag.multipleOf !== void 0)
    addDivisor(agg, bag.multipleOf);
  if (bag.format !== void 0) {
    agg.format ?? (agg.format = bag.format);
    if (bag.format.includes("int"))
      agg.isInt = true;
  }
  if (bag.mime)
    intersectMime(agg, bag.mime);
  for (const pattern of bag.patterns ?? [])
    addPattern(agg, pattern);
  return agg;
}
var formatMap = {
  guid: "uuid",
  url: "uri",
  datetime: "date-time",
  json_string: "json-string",
  regex: ""
  // do not set
};
var exactPatterns = /* @__PURE__ */ new Map([
  [base64Charset, base64],
  [base64urlCharset, base64url]
]);
var exactPattern = (p) => exactPatterns.get(p) ?? p;
var stringProcessor = (schema, ctx, _json, _params) => {
  const json = _json;
  json.type = "string";
  const { minimum, maximum, format, patterns, contentEncoding, laxFormat } = aggregateChecks(schema);
  if (typeof minimum === "number")
    json.minLength = minimum;
  if (typeof maximum === "number")
    json.maxLength = maximum;
  if (format) {
    json.format = formatMap[format] ?? format;
    if (json.format === "")
      delete json.format;
    if (format === "time" || laxFormat) {
      delete json.format;
    }
  }
  if (contentEncoding)
    json.contentEncoding = contentEncoding;
  if (patterns && patterns.size > 0) {
    const patternList = [...patterns].map(exactPattern);
    if (patternList.length === 1)
      json.pattern = patternList[0].source;
    else if (patternList.length > 1) {
      json.allOf = [
        ...patternList.map((regex) => ({
          ...ctx.target === "draft-07" || ctx.target === "draft-04" || ctx.target === "openapi-3.0" ? { type: "string" } : {},
          pattern: regex.source
        }))
      ];
    }
  }
};
var numberProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const { minimum, maximum, multipleOf, exclusiveMaximum, exclusiveMinimum, isInt } = aggregateChecks(schema);
  json.type = isInt ? "integer" : "number";
  const exMin = typeof exclusiveMinimum === "number" && exclusiveMinimum >= (minimum ?? Number.NEGATIVE_INFINITY);
  const exMax = typeof exclusiveMaximum === "number" && exclusiveMaximum <= (maximum ?? Number.POSITIVE_INFINITY);
  const legacy = ctx.target === "draft-04" || ctx.target === "openapi-3.0";
  if (exMin) {
    if (legacy) {
      json.minimum = exclusiveMinimum;
      json.exclusiveMinimum = true;
    } else {
      json.exclusiveMinimum = exclusiveMinimum;
    }
  } else if (typeof minimum === "number") {
    json.minimum = minimum;
  }
  if (exMax) {
    if (legacy) {
      json.maximum = exclusiveMaximum;
      json.exclusiveMaximum = true;
    } else {
      json.exclusiveMaximum = exclusiveMaximum;
    }
  } else if (typeof maximum === "number") {
    json.maximum = maximum;
  }
  if (multipleOf) {
    const divisors = /* @__PURE__ */ new Set();
    for (const divisor of multipleOf) {
      if (Number.isFinite(divisor) && divisor !== 0)
        divisors.add(Math.abs(divisor));
      else
        handleUnrepresentable(schema, ctx, json, params, `A multipleOf divisor of ${divisor} cannot be represented in JSON Schema`);
    }
    const [first, ...rest] = divisors;
    if (first !== void 0)
      json.multipleOf = first;
    if (rest.length)
      json.allOf = [...json.allOf ?? [], ...rest.map((m) => ({ multipleOf: m }))];
  }
};
var booleanProcessor = (_schema, _ctx, json, _params) => {
  json.type = "boolean";
};
var nullProcessor = (_schema, ctx, json, _params) => {
  if (ctx.target === "openapi-3.0") {
    json.type = "string";
    json.nullable = true;
    json.enum = [null];
  } else {
    json.type = "null";
  }
};
var neverProcessor = (_schema, _ctx, json, _params) => {
  json.not = {};
};
var unknownProcessor = (_schema, _ctx, _json, _params) => {
};
var enumProcessor = (schema, _ctx, json, _params) => {
  const def = schema._zod.def;
  const values = getEnumValues(def.entries);
  if (values.length === 0) {
    json.not = {};
    return;
  }
  if (values.every((v) => typeof v === "number"))
    json.type = "number";
  if (values.every((v) => typeof v === "string"))
    json.type = "string";
  json.enum = values;
};
var literalProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  if (def.values.length === 0) {
    json.not = {};
    return;
  }
  const vals = [];
  for (const val of def.values) {
    if (val === void 0) {
      if (handleUnrepresentable(schema, ctx, json, params, "Literal `undefined` cannot be represented in JSON Schema"))
        return;
    } else if (typeof val === "bigint") {
      if (handleUnrepresentable(schema, ctx, json, params, "BigInt literals cannot be represented in JSON Schema"))
        return;
      vals.push(Number(val));
    } else {
      vals.push(val);
    }
  }
  if (vals.length === 0) {
  } else if (vals.length === 1) {
    const val = vals[0];
    json.type = val === null ? "null" : typeof val;
    if (ctx.target === "draft-04" || ctx.target === "openapi-3.0") {
      json.enum = [val];
    } else {
      json.const = val;
    }
  } else {
    if (vals.every((v) => typeof v === "number"))
      json.type = "number";
    if (vals.every((v) => typeof v === "string"))
      json.type = "string";
    if (vals.every((v) => typeof v === "boolean"))
      json.type = "boolean";
    if (vals.every((v) => v === null))
      json.type = "null";
    json.enum = vals;
  }
};
var customProcessor = (schema, ctx, json, params) => {
  handleUnrepresentable(schema, ctx, json, params, "Custom types cannot be represented in JSON Schema");
};
var transformProcessor = (schema, ctx, json, params) => {
  handleUnrepresentable(schema, ctx, json, params, "Transforms cannot be represented in JSON Schema");
};
var arrayProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const def = schema._zod.def;
  const { minimum, maximum } = aggregateChecks(schema);
  if (typeof minimum === "number")
    json.minItems = minimum;
  if (typeof maximum === "number")
    json.maxItems = maximum;
  json.type = "array";
  json.items = processSchema(def.element, ctx, {
    ...params,
    path: [...params.path, "items"]
  });
};
function inputOptin(schema) {
  const def = schema._zod.def;
  if (def.type === "pipe" && def.in._zod.traits.has("$ZodTransform")) {
    return inputOptin(def.out);
  }
  if (def.type === "catch") {
    return inputOptin(def.innerType);
  }
  return schema._zod.optin;
}
var objectProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const def = schema._zod.def;
  const shape = def.shape;
  const symbolKeys = Object.getOwnPropertySymbols(shape);
  if (symbolKeys.length && handleUnrepresentable(schema, ctx, json, params, "Symbol keys cannot be represented in JSON Schema")) {
    return;
  }
  json.type = "object";
  json.properties = {};
  for (const key in shape) {
    assignProp(json.properties, key, processSchema(shape[key], ctx, {
      ...params,
      path: [...params.path, "properties", key]
    }));
  }
  const requiredKeys = [];
  for (const key of Object.keys(shape)) {
    const field = def.shape[key];
    if (ctx.io === "input" ? inputOptin(field) === void 0 : field._zod.optout === void 0) {
      requiredKeys.push(key);
    }
  }
  if (requiredKeys.length > 0) {
    json.required = requiredKeys;
  }
  if (def.catchall?._zod.def.type === "never") {
    json.additionalProperties = false;
  } else if (!def.catchall) {
    if (ctx.io === "output")
      json.additionalProperties = false;
  } else if (def.catchall) {
    json.additionalProperties = processSchema(def.catchall, ctx, {
      ...params,
      path: [...params.path, "additionalProperties"]
    });
  }
};
var unionProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  const isExclusive = def.inclusive === false;
  const options = def.options.map((x, i) => processSchema(x, ctx, {
    ...params,
    path: [...params.path, isExclusive ? "oneOf" : "anyOf", i]
  }));
  if (isExclusive) {
    json.oneOf = options;
  } else {
    json.anyOf = options;
  }
};
var intersectionProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  const a = processSchema(def.left, ctx, {
    ...params,
    path: [...params.path, "allOf", 0]
  });
  const b = processSchema(def.right, ctx, {
    ...params,
    path: [...params.path, "allOf", 1]
  });
  const isSimpleIntersection = (val) => "allOf" in val && Object.keys(val).length === 1;
  const allOf = [
    ...isSimpleIntersection(a) ? a.allOf : [a],
    ...isSimpleIntersection(b) ? b.allOf : [b]
  ];
  json.allOf = allOf;
  ctx.intersections.push(allOf);
};
function stringifyKeyNames(bySchema, json, visited) {
  if (json.$ref) {
    if (visited.has(json))
      return json;
    visited.add(json);
    const def = bySchema.get(json)?.def;
    if (!def)
      return json;
    const inlined = stringifyKeyNames(bySchema, def, visited);
    return inlined === def ? json : inlined;
  }
  for (const keyword of ["anyOf", "oneOf"]) {
    const branches = json[keyword];
    if (!Array.isArray(branches))
      continue;
    const mapped = branches.map((branch) => stringifyKeyNames(bySchema, branch, visited));
    if (mapped.some((branch, i) => branch !== branches[i]))
      json = { ...json, [keyword]: mapped };
  }
  const types = Array.isArray(json.type) ? json.type : [json.type];
  const numericType = !types.includes("string") && types.some((t) => t === "number" || t === "integer");
  const values = json.enum ?? (json.const !== void 0 ? [json.const] : void 0);
  if (!numericType && !values?.some((v) => typeof v === "number"))
    return json;
  const { minimum, maximum, exclusiveMinimum, exclusiveMaximum, multipleOf, format, id, ...rest } = json;
  if (rest.enum)
    rest.enum = rest.enum.map((v) => typeof v === "number" ? String(v) : v);
  else if (typeof rest.const === "number")
    rest.const = String(rest.const);
  if (!numericType)
    return rest;
  rest.type = "string";
  if (!values)
    rest.pattern = (types.includes("number") ? number : integer).source;
  return rest;
}
var pendingRecords = /* @__PURE__ */ new WeakMap();
function rewriteKeyNames(ctx) {
  const bySchema = /* @__PURE__ */ new Map();
  for (const entry of ctx.seen.values()) {
    if (entry.def && !bySchema.has(entry.schema))
      bySchema.set(entry.schema, entry);
  }
  const rewrites = /* @__PURE__ */ new Map();
  for (const record2 of pendingRecords.get(ctx) ?? []) {
    const seen = ctx.seen.get(record2);
    const names = (seen?.def ?? seen?.schema)?.propertyNames;
    if (!names || names === true || rewrites.has(names))
      continue;
    const rewritten = stringifyKeyNames(bySchema, names, /* @__PURE__ */ new Set());
    if (rewritten !== names)
      rewrites.set(names, rewritten);
  }
  if (!rewrites.size)
    return;
  for (const entry of ctx.seen.values()) {
    for (const carrier of [entry.schema, entry.def]) {
      const rewritten = carrier && rewrites.get(carrier.propertyNames);
      if (rewritten)
        carrier.propertyNames = rewritten;
    }
  }
}
var recordProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const def = schema._zod.def;
  json.type = "object";
  const keyType = def.keyType;
  const patterns = aggregateChecks(keyType).patterns;
  if (def.mode === "loose" && patterns && patterns.size > 0) {
    const valueSchema = processSchema(def.valueType, ctx, {
      ...params,
      path: [...params.path, "patternProperties", "*"]
    });
    json.patternProperties = {};
    for (const pattern of patterns) {
      assignProp(json.patternProperties, exactPattern(pattern).source, valueSchema);
    }
  } else {
    if (ctx.target === "draft-07" || ctx.target === "draft-2020-12") {
      json.propertyNames = processSchema(def.keyType, ctx, {
        ...params,
        path: [...params.path, "propertyNames"]
      });
      let pending = pendingRecords.get(ctx);
      if (!pending) {
        pending = [];
        pendingRecords.set(ctx, pending);
        ctx.deferred.push(() => rewriteKeyNames(ctx));
      }
      pending.push(schema);
    }
    json.additionalProperties = processSchema(def.valueType, ctx, {
      ...params,
      path: [...params.path, "additionalProperties"]
    });
  }
  const keyValues = keyType._zod.values;
  const omittableOnInput = ctx.io === "input" && inputOptin(def.valueType) !== void 0;
  if (keyValues && !def.partial && !omittableOnInput) {
    const validKeyValues = [...keyValues].filter((v) => typeof v === "string" || typeof v === "number");
    if (validKeyValues.length > 0) {
      json.required = validKeyValues.map(String);
    }
  }
};
var nullableProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  const inner = processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  if (ctx.target === "openapi-3.0") {
    seen.ref = def.innerType;
    json.nullable = true;
  } else {
    json.anyOf = [inner, { type: "null" }];
  }
};
var nonoptionalProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
};
var UNREPRESENTABLE_DEFAULT = /* @__PURE__ */ Symbol();
function serializeDefaultValue(value, schema, ctx, json, params) {
  let unrepresentable = false;
  const serialized = JSON.stringify(value, (_, val) => {
    if (typeof val !== "bigint")
      return val;
    unrepresentable = true;
    return null;
  });
  if (!unrepresentable)
    return JSON.parse(serialized);
  handleUnrepresentable(schema, ctx, json, params, "BigInt defaults cannot be represented in JSON Schema");
  return UNREPRESENTABLE_DEFAULT;
}
var defaultProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  const value = serializeDefaultValue(def.defaultValue, schema, ctx, json, params);
  if (value !== UNREPRESENTABLE_DEFAULT)
    json.default = value;
};
var prefaultProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  if (ctx.io !== "input")
    return;
  const value = serializeDefaultValue(def.defaultValue, schema, ctx, json, params);
  if (value !== UNREPRESENTABLE_DEFAULT)
    json._prefault = value;
};
var catchProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  let catchValue;
  try {
    catchValue = def.catchValue(void 0);
  } catch {
    handleUnrepresentable(schema, ctx, json, params, "Dynamic catch values are not supported in JSON Schema");
    return;
  }
  json.default = catchValue;
};
var pipeProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  const inIsTransform = def.in._zod.traits.has("$ZodTransform");
  const innerType = ctx.io === "input" ? inIsTransform ? def.out : def.in : def.out;
  processSchema(innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = innerType;
};
var readonlyProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  json.readOnly = true;
};
var optionalProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
};

// node_modules/.pnpm/zod@4.6.7/node_modules/zod/v4/classic/errors.js
var _installedErrorProtos = /* @__PURE__ */ new WeakSet([Object.prototype, Error.prototype]);
function _lazyMethod(proto, key, make) {
  Object.defineProperty(proto, key, {
    configurable: true,
    enumerable: false,
    get() {
      const value = make(this);
      Object.defineProperty(this, key, { value, configurable: true, writable: true });
      return value;
    },
    set(value) {
      Object.defineProperty(this, key, { value, configurable: true, writable: true });
    }
  });
}
var initializer2 = (inst, issues) => {
  $ZodError.init(inst, issues);
  inst.name = "ZodError";
  const proto = Object.getPrototypeOf(inst);
  if (_installedErrorProtos.has(proto))
    return;
  _installedErrorProtos.add(proto);
  _lazyMethod(proto, "format", (self) => (mapper) => formatError(self, mapper));
  _lazyMethod(proto, "flatten", (self) => (mapper) => flattenError(self, mapper));
  _lazyMethod(proto, "addIssue", (self) => (issue2) => {
    self.issues.push(issue2);
    self.message = JSON.stringify(self.issues, jsonStringifyReplacer, 2);
  });
  _lazyMethod(proto, "addIssues", (self) => (issues2) => {
    self.issues.push(...issues2);
    self.message = JSON.stringify(self.issues, jsonStringifyReplacer, 2);
  });
  Object.defineProperty(proto, "isEmpty", {
    configurable: true,
    enumerable: false,
    get() {
      return this.issues.length === 0;
    }
  });
};
var ZodRealError = /* @__PURE__ */ $constructor("ZodError", initializer2, void 0, {
  Parent: Error
});

// node_modules/.pnpm/zod@4.6.7/node_modules/zod/v4/classic/parse.js
var parse = /* @__PURE__ */ _parse(ZodRealError);
var parseAsync = /* @__PURE__ */ _parseAsync(ZodRealError);
var safeParse = /* @__PURE__ */ _safeParse(ZodRealError);
var safeParseAsync = /* @__PURE__ */ _safeParseAsync(ZodRealError);
var encode = /* @__PURE__ */ _encode(ZodRealError);
var decode = /* @__PURE__ */ _decode(ZodRealError);
var encodeAsync = /* @__PURE__ */ _encodeAsync(ZodRealError);
var decodeAsync = /* @__PURE__ */ _decodeAsync(ZodRealError);
var safeEncode = /* @__PURE__ */ _safeEncode(ZodRealError);
var safeDecode = /* @__PURE__ */ _safeDecode(ZodRealError);
var safeEncodeAsync = /* @__PURE__ */ _safeEncodeAsync(ZodRealError);
var safeDecodeAsync = /* @__PURE__ */ _safeDecodeAsync(ZodRealError);

// node_modules/.pnpm/zod@4.6.7/node_modules/zod/v4/classic/schemas.js
function _ensureDefaultLocale() {
  if (!globalConfig.localeError)
    config(en_default());
}
function _ensureDefaultMemoizer() {
  if (!globalConfig.memoizer)
    config({ memoizer: memoizer() });
}
var ZodType = /* @__PURE__ */ $constructor("ZodType", (inst, def) => {
  _ensureDefaultLocale();
  $ZodType.init(inst, def);
  inst.def = def;
  inst.type = def.type;
  return inst;
}, {
  check(...chks) {
    const def = this.def;
    return this.clone(util_exports.mergeDefs(def, {
      checks: [
        ...def.checks ?? [],
        ...chks.map((ch) => typeof ch === "function" ? { _zod: { check: ch, def: { check: "custom" }, onattach: [] } } : ch)
      ]
    }), { parent: true });
  },
  with(...chks) {
    return this.check(...chks);
  },
  clone(def, params) {
    return clone(this, def, params);
  },
  brand() {
    return this;
  },
  register(reg, meta2) {
    reg.add(this, meta2);
    return this;
  },
  refine(check, params) {
    return this.check(refine(check, params));
  },
  superRefine(refinement, params) {
    return this.check(superRefine(refinement, params));
  },
  overwrite(fn) {
    return this.check(_overwrite(fn));
  },
  optional() {
    return optional(this);
  },
  exactOptional() {
    return exactOptional(this);
  },
  nullable() {
    return nullable(this);
  },
  nullish() {
    return optional(nullable(this));
  },
  nonoptional(params) {
    return nonoptional(this, params);
  },
  array() {
    return array(this);
  },
  or(arg) {
    return union([this, arg]);
  },
  and(arg) {
    return intersection(this, arg);
  },
  transform(tx) {
    return pipe(this, transform(tx));
  },
  default(d) {
    return _default(this, d);
  },
  prefault(d) {
    return prefault(this, d);
  },
  catch(params) {
    return _catch(this, params);
  },
  pipe(target) {
    return pipe(this, target);
  },
  readonly() {
    return readonly(this);
  },
  describe(description) {
    const cl = this.clone();
    globalRegistry.add(cl, { description });
    return cl;
  },
  meta(...args2) {
    if (args2.length === 0)
      return globalRegistry.get(this);
    const cl = this.clone();
    globalRegistry.add(cl, args2[0]);
    return cl;
  },
  isOptional() {
    return this.safeParse(void 0).success;
  },
  isNullable() {
    return this.safeParse(null).success;
  },
  apply(fn, ...args2) {
    return args2.length === 0 ? fn(this) : fn(this, ...args2);
  },
  // Overrides core's `~standard` to add `jsonSchema`. Must stay a prototype entry: redefining it per instance demotes instances to dictionary mode.
  get "~standard"() {
    return util_exports.hide(this, "~standard", {
      ...standardProps(this),
      jsonSchema: {
        input: createStandardJSONSchemaMethod(this, "input"),
        output: createStandardJSONSchemaMethod(this, "output")
      }
    });
  },
  set "~standard"(value) {
    util_exports.own(this, "~standard", value);
  },
  parse: function _parse2(data, params) {
    return parse(this, data, params, { callee: _parse2 });
  },
  parseAsync: async function _parseAsync2(data, params) {
    return await parseAsync(this, data, params, { callee: _parseAsync2 });
  },
  safeParse(data, params) {
    return safeParse(this, data, params);
  },
  async safeParseAsync(data, params) {
    return safeParseAsync(this, data, params);
  },
  // `spa` is an alias: same function object as `safeParseAsync`, as before.
  get spa() {
    return this?.safeParseAsync;
  },
  set spa(value) {
    util_exports.own(this, "spa", value);
  },
  validate(data, params) {
    return validate(this, data, params);
  },
  validateAsync(data, params) {
    return validateAsync(this, data, params);
  },
  encode: function _encode2(data, params) {
    return encode(this, data, params, { callee: _encode2 });
  },
  decode: function _decode2(data, params) {
    return decode(this, data, params, { callee: _decode2 });
  },
  encodeAsync: async function _encodeAsync2(data, params) {
    return await encodeAsync(this, data, params, { callee: _encodeAsync2 });
  },
  decodeAsync: async function _decodeAsync2(data, params) {
    return await decodeAsync(this, data, params, { callee: _decodeAsync2 });
  },
  safeEncode(data, params) {
    return safeEncode(this, data, params);
  },
  safeDecode(data, params) {
    return safeDecode(this, data, params);
  },
  async safeEncodeAsync(data, params) {
    return safeEncodeAsync(this, data, params);
  },
  async safeDecodeAsync(data, params) {
    return safeDecodeAsync(this, data, params);
  },
  toJSONSchema(params) {
    return createToJSONSchemaMethod(this, {})(params);
  },
  // Reads through to the registry on every access, so it must not cache.
  get description() {
    return globalRegistry.get(this)?.description;
  },
  // No setter: `schema._def = x` throws, as it did when `_def` was a non-writable own property.
  get _def() {
    return this._zod.def;
  }
});
var _ZodString = /* @__PURE__ */ $constructor(
  "_ZodString",
  (inst, def) => {
    $ZodString.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json, params) => stringProcessor(inst, ctx, json, params);
  },
  /* @__PURE__ */ util_exports.derived({
    format: (inst) => aggregateChecks(inst).format ?? null,
    minLength: (inst) => aggregateChecks(inst).minimum ?? null,
    maxLength: (inst) => aggregateChecks(inst).maximum ?? null
  }, {
    regex(...args2) {
      return this.check(_regex(...args2));
    },
    includes(...args2) {
      return this.check(_includes(...args2));
    },
    startsWith(...args2) {
      return this.check(_startsWith(...args2));
    },
    endsWith(...args2) {
      return this.check(_endsWith(...args2));
    },
    min(...args2) {
      return this.check(_minLength(...args2));
    },
    max(...args2) {
      return this.check(_maxLength(...args2));
    },
    length(...args2) {
      return this.check(_length(...args2));
    },
    nonempty(...args2) {
      return this.check(_minLength(1, ...args2));
    },
    lowercase(params) {
      return this.check(_lowercase(params));
    },
    uppercase(params) {
      return this.check(_uppercase(params));
    },
    trim() {
      return this.check(_trim());
    },
    normalize(...args2) {
      return this.check(_normalize(...args2));
    },
    toLowerCase() {
      return this.check(_toLowerCase());
    },
    toUpperCase() {
      return this.check(_toUpperCase());
    },
    slugify() {
      return this.check(_slugify());
    }
  })
);
var ZodString = /* @__PURE__ */ $constructor("ZodString", (inst, def) => {
  $ZodString.init(inst, def);
  _ZodString.init(inst, def);
}, {
  email(params) {
    return this.check(_email(ZodEmail, params));
  },
  url(params) {
    return this.check(_url(ZodURL, params));
  },
  jwt(params) {
    return this.check(_jwt(ZodJWT, params));
  },
  emoji(params) {
    return this.check(_emoji2(ZodEmoji, params));
  },
  guid(params) {
    return this.check(_guid(ZodGUID, params));
  },
  uuid(params) {
    return this.check(_uuid(ZodUUID, params));
  },
  uuidv4(params) {
    return this.check(_uuidv4(ZodUUID, params));
  },
  uuidv6(params) {
    return this.check(_uuidv6(ZodUUID, params));
  },
  uuidv7(params) {
    return this.check(_uuidv7(ZodUUID, params));
  },
  nanoid(params) {
    return this.check(_nanoid(ZodNanoID, params));
  },
  cuid(params) {
    return this.check(_cuid(ZodCUID, params));
  },
  cuid2(params) {
    return this.check(_cuid2(ZodCUID2, params));
  },
  ulid(params) {
    return this.check(_ulid(ZodULID, params));
  },
  base64(params) {
    return this.check(_base64(ZodBase64, params));
  },
  base64url(params) {
    return this.check(_base64url(ZodBase64URL, params));
  },
  xid(params) {
    return this.check(_xid(ZodXID, params));
  },
  ksuid(params) {
    return this.check(_ksuid(ZodKSUID, params));
  },
  ipv4(params) {
    return this.check(_ipv4(ZodIPv4, params));
  },
  ipv6(params) {
    return this.check(_ipv6(ZodIPv6, params));
  },
  cidrv4(params) {
    return this.check(_cidrv4(ZodCIDRv4, params));
  },
  cidrv6(params) {
    return this.check(_cidrv6(ZodCIDRv6, params));
  },
  e164(params) {
    return this.check(_e164(ZodE164, params));
  },
  datetime(params) {
    return this.check(_isoDateTime(ZodISODateTime, params));
  },
  date(params) {
    return this.check(_isoDate(ZodISODate, params));
  },
  time(params) {
    return this.check(_isoTime(ZodISOTime, params));
  },
  duration(params) {
    return this.check(_isoDuration(ZodISODuration, params));
  }
});
function string2(params) {
  return _string(ZodString, params);
}
var ZodStringFormat = /* @__PURE__ */ $constructor("ZodStringFormat", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  _ZodString.init(inst, def);
});
var ZodISODateTime = /* @__PURE__ */ $constructor("ZodISODateTime", (inst, def) => {
  $ZodISODateTime.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodISODate = /* @__PURE__ */ $constructor("ZodISODate", (inst, def) => {
  $ZodISODate.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodISOTime = /* @__PURE__ */ $constructor("ZodISOTime", (inst, def) => {
  $ZodISOTime.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodISODuration = /* @__PURE__ */ $constructor("ZodISODuration", (inst, def) => {
  $ZodISODuration.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodEmail = /* @__PURE__ */ $constructor("ZodEmail", (inst, def) => {
  $ZodEmail.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodGUID = /* @__PURE__ */ $constructor("ZodGUID", (inst, def) => {
  $ZodGUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodUUID = /* @__PURE__ */ $constructor("ZodUUID", (inst, def) => {
  $ZodUUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodURL = /* @__PURE__ */ $constructor("ZodURL", (inst, def) => {
  $ZodURL.init(inst, def);
  ZodStringFormat.init(inst, def);
});
function url(params) {
  return _url(ZodURL, params);
}
var ZodEmoji = /* @__PURE__ */ $constructor("ZodEmoji", (inst, def) => {
  $ZodEmoji.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodNanoID = /* @__PURE__ */ $constructor("ZodNanoID", (inst, def) => {
  $ZodNanoID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCUID = /* @__PURE__ */ $constructor("ZodCUID", (inst, def) => {
  $ZodCUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCUID2 = /* @__PURE__ */ $constructor("ZodCUID2", (inst, def) => {
  $ZodCUID2.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodULID = /* @__PURE__ */ $constructor("ZodULID", (inst, def) => {
  $ZodULID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodXID = /* @__PURE__ */ $constructor("ZodXID", (inst, def) => {
  $ZodXID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodKSUID = /* @__PURE__ */ $constructor("ZodKSUID", (inst, def) => {
  $ZodKSUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodIPv4 = /* @__PURE__ */ $constructor("ZodIPv4", (inst, def) => {
  $ZodIPv4.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodIPv6 = /* @__PURE__ */ $constructor("ZodIPv6", (inst, def) => {
  $ZodIPv6.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCIDRv4 = /* @__PURE__ */ $constructor("ZodCIDRv4", (inst, def) => {
  $ZodCIDRv4.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCIDRv6 = /* @__PURE__ */ $constructor("ZodCIDRv6", (inst, def) => {
  $ZodCIDRv6.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodBase64 = /* @__PURE__ */ $constructor("ZodBase64", (inst, def) => {
  $ZodBase64.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodBase64URL = /* @__PURE__ */ $constructor("ZodBase64URL", (inst, def) => {
  $ZodBase64URL.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodE164 = /* @__PURE__ */ $constructor("ZodE164", (inst, def) => {
  $ZodE164.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodJWT = /* @__PURE__ */ $constructor("ZodJWT", (inst, def) => {
  $ZodJWT.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodNumber = /* @__PURE__ */ $constructor(
  "ZodNumber",
  (inst, def) => {
    $ZodNumber.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json, params) => numberProcessor(inst, ctx, json, params);
    inst.isFinite = true;
  },
  /* @__PURE__ */ util_exports.derived({
    minValue: (inst) => {
      const { minimum, exclusiveMinimum } = aggregateChecks(inst);
      return Math.max(minimum ?? Number.NEGATIVE_INFINITY, exclusiveMinimum ?? Number.NEGATIVE_INFINITY);
    },
    maxValue: (inst) => {
      const { maximum, exclusiveMaximum } = aggregateChecks(inst);
      return Math.min(maximum ?? Number.POSITIVE_INFINITY, exclusiveMaximum ?? Number.POSITIVE_INFINITY);
    },
    isInt: (inst) => {
      const { isInt, multipleOf } = aggregateChecks(inst);
      return !!isInt || !!multipleOf?.some(Number.isSafeInteger);
    },
    format: (inst) => aggregateChecks(inst).format ?? null
  }, {
    gt(value, params) {
      return this.check(_gt(value, params));
    },
    gte(value, params) {
      return this.check(_gte(value, params));
    },
    min(value, params) {
      return this.check(_gte(value, params));
    },
    lt(value, params) {
      return this.check(_lt(value, params));
    },
    lte(value, params) {
      return this.check(_lte(value, params));
    },
    max(value, params) {
      return this.check(_lte(value, params));
    },
    int(params) {
      return this.check(int(params));
    },
    safe(params) {
      return this.check(int(params));
    },
    positive(params) {
      return this.check(_gt(0, params));
    },
    nonnegative(params) {
      return this.check(_gte(0, params));
    },
    negative(params) {
      return this.check(_lt(0, params));
    },
    nonpositive(params) {
      return this.check(_lte(0, params));
    },
    multipleOf(value, params) {
      return this.check(_multipleOf(value, params));
    },
    step(value, params) {
      return this.check(_multipleOf(value, params));
    },
    finite() {
      return this;
    }
  })
);
function number2(params) {
  return _number(ZodNumber, params);
}
var ZodNumberFormat = /* @__PURE__ */ $constructor("ZodNumberFormat", (inst, def) => {
  $ZodNumberFormat.init(inst, def);
  ZodNumber.init(inst, def);
});
function int(params) {
  return _int(ZodNumberFormat, params);
}
var ZodBoolean = /* @__PURE__ */ $constructor("ZodBoolean", (inst, def) => {
  $ZodBoolean.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => booleanProcessor(inst, ctx, json, params);
});
function boolean2(params) {
  return _boolean(ZodBoolean, params);
}
var ZodNull = /* @__PURE__ */ $constructor("ZodNull", (inst, def) => {
  $ZodNull.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => nullProcessor(inst, ctx, json, params);
});
function _null3(params) {
  return _null2(ZodNull, params);
}
var ZodUnknown = /* @__PURE__ */ $constructor("ZodUnknown", (inst, def) => {
  $ZodUnknown.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => unknownProcessor(inst, ctx, json, params);
});
function unknown() {
  return _unknown(ZodUnknown);
}
var ZodNever = /* @__PURE__ */ $constructor("ZodNever", (inst, def) => {
  $ZodNever.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => neverProcessor(inst, ctx, json, params);
});
function never(params) {
  return _never(ZodNever, params);
}
var ZodArray = /* @__PURE__ */ $constructor("ZodArray", (inst, def) => {
  _ensureDefaultMemoizer();
  $ZodArray.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => arrayProcessor(inst, ctx, json, params);
  inst.element = def.element;
}, {
  min(n, params) {
    return this.check(_minLength(n, params));
  },
  nonempty(params) {
    return this.check(_minLength(1, params));
  },
  max(n, params) {
    return this.check(_maxLength(n, params));
  },
  length(n, params) {
    return this.check(_length(n, params));
  },
  unwrap() {
    return this.element;
  }
});
function array(element, params) {
  return _array(ZodArray, element, params);
}
var ZodObject = /* @__PURE__ */ $constructor("ZodObject", (inst, def) => {
  _ensureDefaultMemoizer();
  $ZodObjectJIT.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => objectProcessor(inst, ctx, json, params);
  util_exports.installLazyProp(inst, "shape", (self) => self._zod.def.shape, false);
}, {
  keyof() {
    return _enum(Object.keys(this._zod.def.shape));
  },
  catchall(catchall) {
    return this.clone(util_exports.mergeDefs(this._zod.def, { catchall }));
  },
  passthrough() {
    return this.clone(util_exports.mergeDefs(this._zod.def, { catchall: unknown() }));
  },
  loose() {
    return this.clone(util_exports.mergeDefs(this._zod.def, { catchall: unknown() }));
  },
  strict() {
    return this.clone(util_exports.mergeDefs(this._zod.def, { catchall: never() }));
  },
  strip() {
    return this.clone(util_exports.mergeDefs(this._zod.def, { catchall: void 0 }));
  },
  extend(incoming) {
    return util_exports.extend(this, incoming);
  },
  safeExtend(incoming) {
    return util_exports.safeExtend(this, incoming);
  },
  merge(other) {
    return util_exports.merge(this, other);
  },
  pick(mask) {
    return util_exports.pick(this, mask);
  },
  omit(mask) {
    return util_exports.omit(this, mask);
  },
  partial(...args2) {
    return util_exports.partial(ZodOptional, this, args2[0]);
  },
  exactPartial(...args2) {
    return util_exports.partial(ZodExactOptional, this, args2[0], "exactPartial");
  },
  required(...args2) {
    return util_exports.required(ZodNonOptional, this, args2[0]);
  }
});
function object(shape, params) {
  const def = {
    type: "object",
    shape: shape ?? {},
    ...util_exports.normalizeParams(params)
  };
  return new ZodObject(def);
}
function looseObject(shape, params) {
  return new ZodObject({
    type: "object",
    shape,
    catchall: unknown(),
    ...util_exports.normalizeParams(params)
  });
}
var ZodUnion = /* @__PURE__ */ $constructor("ZodUnion", (inst, def) => {
  $ZodUnion.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => unionProcessor(inst, ctx, json, params);
  inst.options = def.options;
});
function union(options, params) {
  return new ZodUnion({
    type: "union",
    options,
    ...util_exports.normalizeParams(params)
  });
}
var ZodDiscriminatedUnion = /* @__PURE__ */ $constructor("ZodDiscriminatedUnion", (inst, def) => {
  ZodUnion.init(inst, def);
  $ZodDiscriminatedUnion.init(inst, def);
});
function discriminatedUnion(discriminator, options, params) {
  return new ZodDiscriminatedUnion({
    type: "union",
    options,
    discriminator,
    ...util_exports.normalizeParams(params)
  });
}
var ZodIntersection = /* @__PURE__ */ $constructor("ZodIntersection", (inst, def) => {
  $ZodIntersection.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => intersectionProcessor(inst, ctx, json, params);
});
function intersection(left, right) {
  return new ZodIntersection({
    type: "intersection",
    left,
    right
  });
}
var ZodRecord = /* @__PURE__ */ $constructor("ZodRecord", (inst, def) => {
  _ensureDefaultMemoizer();
  $ZodRecord.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => recordProcessor(inst, ctx, json, params);
  inst.keyType = def.keyType;
  inst.valueType = def.valueType;
});
function record(keyType, valueType, params) {
  if (!valueType || !valueType._zod) {
    return new ZodRecord({
      type: "record",
      keyType: string2(),
      valueType: keyType,
      ...util_exports.normalizeParams(valueType)
    });
  }
  return new ZodRecord({
    type: "record",
    keyType,
    valueType,
    ...util_exports.normalizeParams(params)
  });
}
var ZodEnum = /* @__PURE__ */ $constructor("ZodEnum", (inst, def) => {
  $ZodEnum.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => enumProcessor(inst, ctx, json, params);
  inst.enum = def.entries;
  inst.options = [...inst._zod.values];
  const keys = new Set(Object.keys(def.entries));
  inst.extract = (values, params) => {
    const newEntries = {};
    for (const value of values) {
      if (keys.has(value)) {
        newEntries[value] = def.entries[value];
      } else
        throw new Error(`Key ${value} not found in enum`);
    }
    return new ZodEnum({
      ...def,
      checks: [],
      ...util_exports.normalizeParams(params),
      entries: newEntries
    });
  };
  inst.exclude = (values, params) => {
    const newEntries = { ...def.entries };
    for (const value of values) {
      if (keys.has(value)) {
        delete newEntries[value];
      } else
        throw new Error(`Key ${value} not found in enum`);
    }
    return new ZodEnum({
      ...def,
      checks: [],
      ...util_exports.normalizeParams(params),
      entries: newEntries
    });
  };
});
function _enum(values, params) {
  const entries = Array.isArray(values) ? Object.fromEntries(values.map((v) => [v, v])) : values;
  return new ZodEnum({
    type: "enum",
    entries,
    ...util_exports.normalizeParams(params)
  });
}
var ZodLiteral = /* @__PURE__ */ $constructor("ZodLiteral", (inst, def) => {
  $ZodLiteral.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => literalProcessor(inst, ctx, json, params);
  inst.values = new Set(def.values);
  Object.defineProperty(inst, "value", {
    get() {
      if (def.values.length > 1) {
        throw new Error("This schema contains multiple valid literal values. Use `.values` instead.");
      }
      return def.values[0];
    }
  });
});
function literal(value, params) {
  return new ZodLiteral({
    type: "literal",
    values: Array.isArray(value) ? value : [value],
    ...util_exports.normalizeParams(params)
  });
}
var ZodTransform = /* @__PURE__ */ $constructor("ZodTransform", (inst, def) => {
  _ensureDefaultMemoizer();
  $ZodTransform.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => transformProcessor(inst, ctx, json, params);
  inst._zod.parse = (payload, _ctx) => {
    if (_ctx.direction === "backward") {
      throw new $ZodEncodeError(inst.constructor.name);
    }
    payload.addIssue = (issue2) => {
      if (typeof issue2 === "string") {
        payload.issues.push(util_exports.issue(issue2, payload.value, def));
      } else {
        const _issue = issue2;
        if (_issue.fatal)
          _issue.continue = false;
        _issue.code ?? (_issue.code = "custom");
        if (!("input" in _issue))
          _issue.input = payload.value;
        _issue.inst ?? (_issue.inst = inst);
        payload.issues.push(util_exports.issue(_issue));
      }
    };
    const output = def.transform(payload.value, payload);
    if (output instanceof Promise) {
      return output.then((output2) => {
        payload.value = output2;
        return payload;
      });
    }
    payload.value = output;
    return payload;
  };
});
function transform(fn) {
  return new ZodTransform({
    type: "transform",
    transform: fn
  });
}
var ZodOptional = /* @__PURE__ */ $constructor("ZodOptional", (inst, def) => {
  $ZodOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => optionalProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function optional(innerType) {
  return new ZodOptional({
    type: "optional",
    innerType
  });
}
var ZodExactOptional = /* @__PURE__ */ $constructor("ZodExactOptional", (inst, def) => {
  $ZodExactOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => optionalProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function exactOptional(innerType) {
  return new ZodExactOptional({
    type: "optional",
    innerType
  });
}
var ZodNullable = /* @__PURE__ */ $constructor("ZodNullable", (inst, def) => {
  $ZodNullable.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => nullableProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function nullable(innerType) {
  return new ZodNullable({
    type: "nullable",
    innerType
  });
}
var ZodDefault = /* @__PURE__ */ $constructor("ZodDefault", (inst, def) => {
  $ZodDefault.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => defaultProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
  inst.removeDefault = inst.unwrap;
});
function _default(innerType, defaultValue) {
  return new ZodDefault({
    type: "default",
    innerType,
    get defaultValue() {
      return typeof defaultValue === "function" ? defaultValue() : util_exports.shallowClone(defaultValue);
    }
  });
}
var ZodPrefault = /* @__PURE__ */ $constructor("ZodPrefault", (inst, def) => {
  $ZodPrefault.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => prefaultProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function prefault(innerType, defaultValue) {
  return new ZodPrefault({
    type: "prefault",
    innerType,
    get defaultValue() {
      return typeof defaultValue === "function" ? defaultValue() : util_exports.shallowClone(defaultValue);
    }
  });
}
var ZodNonOptional = /* @__PURE__ */ $constructor("ZodNonOptional", (inst, def) => {
  $ZodNonOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => nonoptionalProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function nonoptional(innerType, params) {
  return new ZodNonOptional({
    type: "nonoptional",
    innerType,
    ...util_exports.normalizeParams(params)
  });
}
var ZodCatch = /* @__PURE__ */ $constructor("ZodCatch", (inst, def) => {
  $ZodCatch.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => catchProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
  inst.removeCatch = inst.unwrap;
});
function _catch(innerType, catchValue) {
  return new ZodCatch({
    type: "catch",
    innerType,
    catchValue: typeof catchValue === "function" ? catchValue : util_exports.constantCatch(catchValue)
  });
}
var ZodPipe = /* @__PURE__ */ $constructor("ZodPipe", (inst, def) => {
  $ZodPipe.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => pipeProcessor(inst, ctx, json, params);
  inst.in = def.in;
  inst.out = def.out;
});
function pipe(in_, out2) {
  return new ZodPipe({
    type: "pipe",
    in: in_,
    out: out2
    // ...util.normalizeParams(params),
  });
}
var ZodPreprocess = /* @__PURE__ */ $constructor("ZodPreprocess", (inst, def) => {
  ZodPipe.init(inst, def);
  $ZodPreprocess.init(inst, def);
});
var ZodReadonly = /* @__PURE__ */ $constructor("ZodReadonly", (inst, def) => {
  $ZodReadonly.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => readonlyProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function readonly(innerType) {
  return new ZodReadonly({
    type: "readonly",
    innerType
  });
}
var ZodCustom = /* @__PURE__ */ $constructor("ZodCustom", (inst, def) => {
  $ZodCustom.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => customProcessor(inst, ctx, json, params);
});
function refine(fn, _params = {}) {
  return _refine(ZodCustom, fn, _params);
}
function superRefine(fn, params) {
  return _superRefine(fn, params);
}
function preprocess(fn, schema) {
  return new ZodPreprocess({
    type: "pipe",
    in: transform(fn),
    out: schema
  });
}

// node_modules/.pnpm/zod@4.6.7/node_modules/zod/v4/classic/iso.js
var iso_exports = {};
__export(iso_exports, {
  ZodISODate: () => ZodISODate,
  ZodISODateTime: () => ZodISODateTime,
  ZodISODuration: () => ZodISODuration,
  ZodISOTime: () => ZodISOTime,
  date: () => date2,
  datetime: () => datetime2,
  duration: () => duration2,
  time: () => time2
});
function datetime2(params) {
  return _isoDateTime(ZodISODateTime, params);
}
function date2(params) {
  return _isoDate(ZodISODate, params);
}
function time2(params) {
  return _isoTime(ZodISOTime, params);
}
function duration2(params) {
  return _isoDuration(ZodISODuration, params);
}

// node_modules/.pnpm/@agentclientprotocol+sdk@2.15.0_zod@4.6.7/node_modules/@agentclientprotocol/sdk/dist/core/schema-deserialize.js
var skippedItem = /* @__PURE__ */ Symbol("skippedItem");
function parseNested(schema, value, context) {
  const result2 = schema["~standard"].validate(value);
  if (result2 instanceof Promise) {
    result2.catch(() => {
    });
    return schema.parse(value);
  }
  if (!result2.issues)
    return result2.value;
  for (const issue2 of result2.issues) {
    context.addIssue({ ...issue2, input: value });
  }
  return NEVER;
}
function defaultOnError(schema, fallback) {
  return schema.catch(fallback);
}
function requiredDefaultOnError(schema, fallback) {
  const schemaWithCatch = schema.catch(fallback);
  return unknown().transform((value, context) => {
    if (value !== void 0)
      return schemaWithCatch.parse(value);
    context.addIssue({
      code: "custom",
      message: "Required value is missing"
    });
    return NEVER;
  });
}
function stringTag(value, key) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return void 0;
  }
  const tag = value[key];
  return typeof tag === "string" ? tag : void 0;
}
function excludeKnownTags(schema, key, knownTags) {
  return schema.superRefine((value, context) => {
    const tag = stringTag(value, key);
    if (tag !== void 0 && knownTags.includes(tag)) {
      context.addIssue({
        code: "custom",
        path: [key],
        message: `${key} ${JSON.stringify(tag)} is reserved by a known variant, but the value does not match that variant's schema`
      });
    }
  });
}
function literalTag(option, key) {
  if (option instanceof ZodIntersection) {
    return literalTag(option.def.left, key) ?? literalTag(option.def.right, key);
  }
  if (option instanceof ZodObject) {
    const field = option.shape[key];
    if (field instanceof ZodLiteral)
      return field.value;
  }
  return void 0;
}
function selectOptionsByTag(schema, key) {
  if (!(schema instanceof ZodUnion))
    return () => schema;
  const { options } = schema;
  const tags = options.map((option) => literalTag(option, key));
  const optionsFor = (tag) => union(options.filter((_, index) => tags[index] === void 0 || tags[index] === tag));
  const byTag = /* @__PURE__ */ new Map();
  for (const tag of tags) {
    if (tag !== void 0)
      byTag.set(tag, optionsFor(tag));
  }
  const untagged = optionsFor(void 0);
  return (tag) => tag === void 0 ? schema : byTag.get(tag) ?? untagged;
}
function preserveCustomPayload(schema, key, knownTags) {
  const selectOptions2 = selectOptionsByTag(schema, key);
  return unknown().transform((value, context) => {
    const tag = stringTag(value, key);
    const parsed = parseNested(selectOptions2(tag), value, context);
    if (parsed === NEVER)
      return NEVER;
    const output = parsed;
    if (tag !== void 0 && !knownTags.includes(tag)) {
      const raw = value;
      for (const [property, rawValue] of Object.entries(raw)) {
        if (property === "__proto__")
          continue;
        if (!Object.hasOwn(output, property))
          output[property] = rawValue;
      }
    }
    return output;
  });
}
function defaultOnErrorOptionalStringTag(schema, key) {
  return preprocess((value) => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return value;
    }
    const record2 = value;
    const tag = record2[key];
    if (tag === void 0 || tag === null || typeof tag === "string") {
      return value;
    }
    const normalized = { ...record2 };
    delete normalized[key];
    return normalized;
  }, schema);
}
function vecSkipError(itemSchema) {
  return array(itemSchema.catch(skippedItem)).transform((items) => items.filter((item) => item !== skippedItem));
}
function defaultOnNull(schema, empty) {
  return preprocess((value) => value === null ? empty() : value, schema);
}
function wideInt() {
  return number2().refine(Number.isInteger, {
    error: "Invalid input: expected int, received number"
  });
}
function forbidKeys(schema, keys) {
  return unknown().transform((value, context) => {
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      const record2 = value;
      const present = keys.filter((key) => Object.hasOwn(record2, key) && record2[key] !== void 0);
      if (present.length > 0) {
        for (const key of present) {
          context.addIssue({
            code: "custom",
            path: [key],
            message: `\`${key}\` is not allowed here`
          });
        }
        return NEVER;
      }
    }
    return parseNested(schema, value, context);
  });
}
function untaggedFallback(schema, key, rule) {
  return unknown().transform((value, context) => {
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      const tag = value[key];
      const rejected = "reserved" in rule ? typeof tag === "string" && rule.reserved.includes(tag) : tag !== void 0 && !(typeof tag === "string" && rule.allowed.includes(tag));
      if (rejected) {
        context.addIssue({
          code: "custom",
          path: [key],
          message: "reserved" in rule ? `${key} ${JSON.stringify(tag)} is reserved by another variant, but the value does not match that variant's schema` : `${key} ${JSON.stringify(tag)} does not select this variant: omit it or use one of ${JSON.stringify(rule.allowed)}`
        });
        return NEVER;
      }
    }
    return parseNested(schema, value, context);
  });
}
function requireCompanionKey(schema, key, companion) {
  return schema.superRefine((value, context) => {
    if (stringTag(value, key) === void 0)
      return;
    if (stringTag(value, companion) !== void 0)
      return;
    context.addIssue({
      code: "custom",
      path: [companion],
      message: `\`${companion}\` is required when \`${key}\` is present`
    });
  });
}
function exactlyOneByRequiredKeys(options, requiredKeys) {
  if (options.length !== requiredKeys.length) {
    throw new Error("exactlyOneByRequiredKeys: options/keys length mismatch");
  }
  const expected = requiredKeys.map((keys) => keys.map((key) => `\`${key}\``).join(" + ")).join(" or ");
  return unknown().transform((value, context) => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      context.addIssue({
        code: "invalid_type",
        expected: "object",
        input: value
      });
      return NEVER;
    }
    const record2 = value;
    const candidates = requiredKeys.flatMap((keys, index) => keys.every((key) => Object.hasOwn(record2, key) && record2[key] !== void 0) ? [index] : []);
    if (candidates.length !== 1) {
      context.addIssue({
        code: "custom",
        message: `Expected exactly one of ${expected}, found ${candidates.length}`
      });
      return NEVER;
    }
    return parseNested(options[candidates[0]], value, context);
  });
}

// node_modules/.pnpm/@agentclientprotocol+sdk@2.15.0_zod@4.6.7/node_modules/@agentclientprotocol/sdk/dist/v1/unstable/schema/zod.gen.js
var zRequestId = union([wideInt(), string2()]).nullable();
var zSessionId = string2();
var zWriteTextFileRequest = object({
  sessionId: zSessionId,
  path: string2(),
  content: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zReadTextFileRequest = object({
  sessionId: zSessionId,
  path: string2(),
  line: int().gte(0).max(4294967295, {
    error: "Invalid value: Expected uint32 to be <= 4294967295"
  }).nullish(),
  limit: int().gte(0).max(4294967295, {
    error: "Invalid value: Expected uint32 to be <= 4294967295"
  }).nullish(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zToolCallId = string2();
var zToolKind = union([
  literal("read"),
  literal("edit"),
  literal("delete"),
  literal("move"),
  literal("search"),
  literal("execute"),
  literal("think"),
  literal("fetch"),
  literal("switch_mode"),
  literal("other")
]);
var zToolCallStatus = union([
  literal("pending"),
  literal("in_progress"),
  literal("completed"),
  literal("failed")
]);
var zRole = union([literal("assistant"), literal("user")]);
var zAnnotations = object({
  audience: defaultOnError(vecSkipError(zRole).nullish(), () => void 0),
  lastModified: defaultOnError(string2().nullish(), () => void 0),
  priority: defaultOnError(number2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zTextContent = object({
  annotations: defaultOnError(zAnnotations.nullish(), () => void 0),
  text: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zImageContent = object({
  annotations: defaultOnError(zAnnotations.nullish(), () => void 0),
  data: string2(),
  mimeType: string2(),
  uri: defaultOnError(string2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAudioContent = object({
  annotations: defaultOnError(zAnnotations.nullish(), () => void 0),
  data: string2(),
  mimeType: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zResourceLink = object({
  annotations: defaultOnError(zAnnotations.nullish(), () => void 0),
  description: defaultOnError(string2().nullish(), () => void 0),
  mimeType: defaultOnError(string2().nullish(), () => void 0),
  name: string2(),
  size: defaultOnError(wideInt().nullish(), () => void 0),
  title: defaultOnError(string2().nullish(), () => void 0),
  uri: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zTextResourceContents = object({
  mimeType: defaultOnError(string2().nullish(), () => void 0),
  text: string2(),
  uri: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zBlobResourceContents = object({
  blob: string2(),
  mimeType: defaultOnError(string2().nullish(), () => void 0),
  uri: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zEmbeddedResourceResource = union([
  zTextResourceContents,
  zBlobResourceContents
]);
var zEmbeddedResource = object({
  annotations: defaultOnError(zAnnotations.nullish(), () => void 0),
  resource: zEmbeddedResourceResource,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zContentBlock = union([
  zTextContent.and(object({
    type: literal("text")
  })),
  zImageContent.and(object({
    type: literal("image")
  })),
  zAudioContent.and(object({
    type: literal("audio")
  })),
  zResourceLink.and(object({
    type: literal("resource_link")
  })),
  zEmbeddedResource.and(object({
    type: literal("resource")
  }))
]);
var zContent = object({
  content: zContentBlock,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zDiff = object({
  path: string2(),
  oldText: defaultOnError(string2().nullish(), () => void 0),
  newText: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zTerminalId = string2();
var zTerminal = object({
  terminalId: zTerminalId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionReference = object({
  sessionId: zSessionId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zToolCallContent = union([
  zContent.and(object({
    type: literal("content")
  })),
  zDiff.and(object({
    type: literal("diff")
  })),
  zTerminal.and(object({
    type: literal("terminal")
  })),
  zSessionReference.and(object({
    type: literal("session")
  }))
]);
var zToolCallLocation = object({
  path: string2(),
  line: defaultOnError(int().gte(0).max(4294967295, {
    error: "Invalid value: Expected uint32 to be <= 4294967295"
  }).nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zToolCallUpdate = object({
  toolCallId: zToolCallId,
  kind: defaultOnError(zToolKind.nullish(), () => void 0),
  status: defaultOnError(zToolCallStatus.nullish(), () => void 0),
  title: defaultOnError(string2().nullish(), () => void 0),
  name: defaultOnError(string2().nullish(), () => void 0),
  content: defaultOnError(vecSkipError(zToolCallContent).nullish(), () => void 0),
  locations: defaultOnError(vecSkipError(zToolCallLocation).nullish(), () => void 0),
  rawInput: defaultOnError(unknown().optional(), () => void 0),
  rawOutput: defaultOnError(unknown().optional(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPermissionOptionId = string2();
var zPermissionOptionKind = union([
  literal("allow_once"),
  literal("allow_always"),
  literal("reject_once"),
  literal("reject_always")
]);
var zPermissionOption = object({
  optionId: zPermissionOptionId,
  name: string2(),
  kind: zPermissionOptionKind,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zRequestPermissionRequest = object({
  sessionId: zSessionId,
  toolCall: zToolCallUpdate,
  options: array(zPermissionOption),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zEnvVariable = object({
  name: string2(),
  value: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCreateTerminalRequest = object({
  sessionId: zSessionId,
  command: string2(),
  args: defaultOnNull(array(string2()), () => []).optional(),
  env: defaultOnNull(array(zEnvVariable), () => []).optional(),
  cwd: string2().nullish(),
  outputByteLimit: wideInt().gte(0).nullish(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zTerminalOutputRequest = object({
  sessionId: zSessionId,
  terminalId: zTerminalId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zReleaseTerminalRequest = object({
  sessionId: zSessionId,
  terminalId: zTerminalId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zWaitForTerminalExitRequest = object({
  sessionId: zSessionId,
  terminalId: zTerminalId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zKillTerminalRequest = object({
  sessionId: zSessionId,
  terminalId: zTerminalId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zElicitationSessionScope = object({
  sessionId: zSessionId,
  toolCallId: defaultOnError(zToolCallId.nullish(), () => void 0)
});
var zElicitationRequestScope = object({
  requestId: zRequestId
});
var zElicitationSchemaType = literal("object");
var zStringFormat = union([
  literal("email"),
  literal("uri"),
  literal("date"),
  literal("date-time")
]);
var zEnumOption = object({
  const: string2(),
  title: string2(),
  description: defaultOnError(string2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zStringPropertySchema = object({
  title: defaultOnError(string2().nullish(), () => void 0),
  description: defaultOnError(string2().nullish(), () => void 0),
  minLength: int().gte(0).max(4294967295, {
    error: "Invalid value: Expected uint32 to be <= 4294967295"
  }).nullish(),
  maxLength: int().gte(0).max(4294967295, {
    error: "Invalid value: Expected uint32 to be <= 4294967295"
  }).nullish(),
  pattern: string2().nullish(),
  format: zStringFormat.nullish(),
  default: defaultOnError(string2().nullish(), () => void 0),
  enum: array(string2()).nullish(),
  oneOf: array(zEnumOption).nullish(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zNumberPropertySchema = object({
  title: defaultOnError(string2().nullish(), () => void 0),
  description: defaultOnError(string2().nullish(), () => void 0),
  minimum: number2().nullish(),
  maximum: number2().nullish(),
  default: defaultOnError(number2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zIntegerPropertySchema = object({
  title: defaultOnError(string2().nullish(), () => void 0),
  description: defaultOnError(string2().nullish(), () => void 0),
  minimum: wideInt().nullish(),
  maximum: wideInt().nullish(),
  default: defaultOnError(wideInt().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zBooleanPropertySchema = object({
  title: defaultOnError(string2().nullish(), () => void 0),
  description: defaultOnError(string2().nullish(), () => void 0),
  default: defaultOnError(boolean2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zStringMultiSelectItems = object({
  enum: array(string2()),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zTitledMultiSelectItems = object({
  anyOf: array(zEnumOption),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zMultiSelectItems = preserveCustomPayload(union([
  zStringMultiSelectItems.and(object({
    type: literal("string")
  })),
  excludeKnownTags(object({
    type: string2()
  }), "type", ["string"]),
  zTitledMultiSelectItems
]), "type", ["string"]);
var zMultiSelectPropertySchema = object({
  title: defaultOnError(string2().nullish(), () => void 0),
  description: defaultOnError(string2().nullish(), () => void 0),
  minItems: wideInt().gte(0).nullish(),
  maxItems: wideInt().gte(0).nullish(),
  items: zMultiSelectItems,
  default: defaultOnError(vecSkipError(string2()).nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zElicitationPropertySchema = preserveCustomPayload(union([
  zStringPropertySchema.and(object({
    type: literal("string")
  })),
  zNumberPropertySchema.and(object({
    type: literal("number")
  })),
  zIntegerPropertySchema.and(object({
    type: literal("integer")
  })),
  zBooleanPropertySchema.and(object({
    type: literal("boolean")
  })),
  zMultiSelectPropertySchema.and(object({
    type: literal("array")
  })),
  excludeKnownTags(object({
    type: string2()
  }), "type", ["array", "boolean", "integer", "number", "string"])
]), "type", ["array", "boolean", "integer", "number", "string"]);
var zElicitationSchema = object({
  type: defaultOnError(zElicitationSchemaType.optional().default("object"), () => "object"),
  title: defaultOnError(string2().nullish(), () => void 0),
  properties: record(string2(), zElicitationPropertySchema).optional().default({}),
  required: array(string2()).nullish(),
  description: defaultOnError(string2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zElicitationFormMode = intersection(union([zElicitationSessionScope, zElicitationRequestScope]), object({
  requestedSchema: zElicitationSchema
}));
var zElicitationId = string2();
var zElicitationUrlMode = intersection(union([zElicitationSessionScope, zElicitationRequestScope]), object({
  elicitationId: zElicitationId,
  url: url()
}));
var zCreateElicitationRequest = preserveCustomPayload(intersection(union([
  zElicitationFormMode.and(object({
    mode: literal("form")
  })),
  zElicitationUrlMode.and(object({
    mode: literal("url")
  })),
  excludeKnownTags(intersection(union([zElicitationSessionScope, zElicitationRequestScope]), object({
    mode: string2()
  })), "mode", ["form", "url"])
]), object({
  message: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
})), "mode", ["form", "url"]);
var zMcpServerAcpId = string2();
var zMcpRequestId = string2();
var zMessageMcpRequest = requireCompanionKey(object({
  serverId: zMcpServerAcpId,
  requestId: zMcpRequestId,
  method: string2(),
  params: record(string2(), unknown()).nullish(),
  sessionId: zSessionId.nullish(),
  toolCallId: defaultOnError(zToolCallId.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
}), "toolCallId", "sessionId");
var zExtRequest = unknown();
var zAgentRequest = object({
  id: zRequestId,
  method: string2(),
  params: union([
    zWriteTextFileRequest,
    zReadTextFileRequest,
    zRequestPermissionRequest,
    zCreateTerminalRequest,
    zTerminalOutputRequest,
    zReleaseTerminalRequest,
    zWaitForTerminalExitRequest,
    zKillTerminalRequest,
    zCreateElicitationRequest,
    zMessageMcpRequest,
    zExtRequest
  ]).nullish()
});
var zProtocolVersion = int().gte(0).lte(65535);
var zPromptCapabilities = object({
  image: defaultOnError(boolean2().optional().default(false), () => false),
  audio: defaultOnError(boolean2().optional().default(false), () => false),
  embeddedContext: defaultOnError(boolean2().optional().default(false), () => false),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zMcpCapabilities = object({
  http: defaultOnError(boolean2().optional().default(false), () => false),
  sse: defaultOnError(boolean2().optional().default(false), () => false),
  acp: defaultOnError(boolean2().optional().default(false), () => false),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionListCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionDeleteCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionAdditionalDirectoriesCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionSystemPromptOverrideCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionSystemPromptModeCapabilities = object({
  override: defaultOnError(zSessionSystemPromptOverrideCapabilities.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionSystemPromptCapabilities = object({
  mode: defaultOnError(zSessionSystemPromptModeCapabilities.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionForkCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionArchiveCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionStatusCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionOptionsCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionTitleCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionResumeCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionCloseCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionCapabilities = object({
  list: defaultOnError(zSessionListCapabilities.nullish(), () => void 0),
  delete: defaultOnError(zSessionDeleteCapabilities.nullish(), () => void 0),
  additionalDirectories: defaultOnError(zSessionAdditionalDirectoriesCapabilities.nullish(), () => void 0),
  systemPrompt: defaultOnError(zSessionSystemPromptCapabilities.nullish(), () => void 0),
  fork: defaultOnError(zSessionForkCapabilities.nullish(), () => void 0),
  archive: defaultOnError(zSessionArchiveCapabilities.nullish(), () => void 0),
  status: defaultOnError(zSessionStatusCapabilities.nullish(), () => void 0),
  options: defaultOnError(zSessionOptionsCapabilities.nullish(), () => void 0),
  title: defaultOnError(zSessionTitleCapabilities.nullish(), () => void 0),
  resume: defaultOnError(zSessionResumeCapabilities.nullish(), () => void 0),
  close: defaultOnError(zSessionCloseCapabilities.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAuthStatusCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zLogoutCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAgentAuthCapabilities = object({
  status: defaultOnError(zAuthStatusCapabilities.nullish(), () => void 0),
  logout: defaultOnError(zLogoutCapabilities.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zProvidersCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zQuotaCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAgentCapabilities = object({
  loadSession: defaultOnError(boolean2().optional().default(false), () => false),
  promptCapabilities: defaultOnError(zPromptCapabilities.optional().default({
    image: false,
    audio: false,
    embeddedContext: false
  }), () => ({
    image: false,
    audio: false,
    embeddedContext: false
  })),
  mcpCapabilities: defaultOnError(zMcpCapabilities.optional().default({
    http: false,
    sse: false,
    acp: false
  }), () => ({
    http: false,
    sse: false,
    acp: false
  })),
  sessionCapabilities: defaultOnError(zSessionCapabilities.optional().default({}), () => ({})),
  auth: defaultOnError(zAgentAuthCapabilities.optional().default({}), () => ({})),
  providers: defaultOnError(zProvidersCapabilities.nullish(), () => void 0),
  quota: defaultOnError(zQuotaCapabilities.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAuthMethodId = string2();
var zAuthMethodTerminal = object({
  id: zAuthMethodId,
  name: string2(),
  description: defaultOnError(string2().nullish(), () => void 0),
  args: defaultOnNull(array(string2()), () => []).optional(),
  env: defaultOnNull(record(string2(), string2()), () => ({})).optional(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAuthMethodAgent = object({
  id: zAuthMethodId,
  name: string2(),
  description: defaultOnError(string2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAuthMethod = union([
  zAuthMethodTerminal.and(object({
    type: literal("terminal")
  })),
  zAuthMethodAgent
]);
var zImplementation = object({
  name: string2(),
  title: defaultOnError(string2().nullish(), () => void 0),
  version: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zInitializeResponse = object({
  protocolVersion: zProtocolVersion,
  agentCapabilities: defaultOnError(zAgentCapabilities.optional().default({
    loadSession: false,
    promptCapabilities: {
      image: false,
      audio: false,
      embeddedContext: false
    },
    mcpCapabilities: {
      http: false,
      sse: false,
      acp: false
    },
    sessionCapabilities: {},
    auth: {}
  }), () => ({
    loadSession: false,
    promptCapabilities: {
      image: false,
      audio: false,
      embeddedContext: false
    },
    mcpCapabilities: {
      http: false,
      sse: false,
      acp: false
    },
    sessionCapabilities: {},
    auth: {}
  })),
  authMethods: defaultOnError(vecSkipError(zAuthMethod).optional().default([]), () => []),
  agentInfo: defaultOnError(zImplementation.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAuthenticateResponse = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zProviderId = string2();
var zLlmProtocol = union([
  literal("anthropic"),
  literal("openai"),
  literal("azure"),
  literal("vertex"),
  literal("bedrock"),
  string2()
]);
var zProviderCurrentConfig = object({
  apiType: zLlmProtocol,
  baseUrl: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zProviderInfo = object({
  providerId: zProviderId,
  supported: requiredDefaultOnError(vecSkipError(zLlmProtocol), () => []),
  required: boolean2(),
  current: zProviderCurrentConfig.nullish(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zListProvidersResponse = object({
  providers: array(zProviderInfo),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSetProviderResponse = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zDisableProviderResponse = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zLogoutResponse = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAuthState = union([
  literal("authenticated"),
  literal("unauthenticated"),
  literal("not_required"),
  literal("unknown"),
  string2()
]);
var zAuthAccount = object({
  label: string2(),
  description: defaultOnError(string2().nullish(), () => void 0),
  active: defaultOnError(boolean2().nullish(), () => void 0),
  name: defaultOnError(string2().nullish(), () => void 0),
  email: defaultOnError(string2().nullish(), () => void 0),
  organization: defaultOnError(string2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAuthStatusResponse = object({
  state: zAuthState,
  accounts: defaultOnError(vecSkipError(zAuthAccount).optional(), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zQuotaPoolId = string2();
var zQuotaPoolState = union([
  literal("available"),
  literal("exhausted"),
  literal("unavailable"),
  string2()
]);
var zQuotaMeterId = string2();
var zQuotaMeterStatus = union([
  literal("ok"),
  literal("warning"),
  literal("exceeded"),
  string2()
]);
var zQuotaMeter = object({
  meterId: zQuotaMeterId,
  label: defaultOnError(string2().nullish(), () => void 0),
  usedPercent: defaultOnError(number2().nullish(), () => void 0),
  used: defaultOnError(number2().nullish(), () => void 0),
  limit: defaultOnError(number2().nullish(), () => void 0),
  remaining: defaultOnError(number2().nullish(), () => void 0),
  unit: defaultOnError(string2().nullish(), () => void 0),
  window: defaultOnError(string2().nullish(), () => void 0),
  resetsAt: defaultOnError(iso_exports.datetime({ offset: true }).nullish(), () => void 0),
  status: defaultOnError(zQuotaMeterStatus.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zQuotaPool = object({
  poolId: zQuotaPoolId,
  label: defaultOnError(string2().nullish(), () => void 0),
  description: defaultOnError(string2().nullish(), () => void 0),
  url: defaultOnError(url().nullish(), () => void 0),
  state: defaultOnError(zQuotaPoolState.nullish(), () => void 0),
  meters: requiredDefaultOnError(vecSkipError(zQuotaMeter), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zQuotaStatusResponse = object({
  pools: requiredDefaultOnError(vecSkipError(zQuotaPool), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionModeId = string2();
var zSessionMode = object({
  id: zSessionModeId,
  name: string2(),
  description: defaultOnError(string2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionModeState = object({
  currentModeId: zSessionModeId,
  availableModes: requiredDefaultOnError(vecSkipError(zSessionMode), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionConfigId = string2();
var zSessionConfigOptionCategory = union([
  literal("mode"),
  literal("model"),
  literal("model_config"),
  literal("speed"),
  literal("thought_level"),
  string2()
]);
var zSessionConfigValueId = string2();
var zSessionConfigSelectOption = object({
  value: zSessionConfigValueId,
  name: string2(),
  description: defaultOnError(string2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionConfigGroupId = string2();
var zSessionConfigSelectGroup = object({
  group: zSessionConfigGroupId,
  name: string2(),
  options: requiredDefaultOnError(vecSkipError(zSessionConfigSelectOption), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionConfigSelectOptions = union([
  array(zSessionConfigSelectOption),
  array(zSessionConfigSelectGroup)
]);
var zSessionConfigSelect = object({
  currentValue: zSessionConfigValueId,
  options: zSessionConfigSelectOptions
});
var zSessionConfigBoolean = object({
  currentValue: boolean2()
});
var zSessionConfigOption = intersection(union([
  zSessionConfigSelect.and(object({
    type: literal("select")
  })),
  zSessionConfigBoolean.and(object({
    type: literal("boolean")
  }))
]), object({
  id: zSessionConfigId,
  name: string2(),
  description: defaultOnError(string2().nullish(), () => void 0),
  category: defaultOnError(zSessionConfigOptionCategory.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
}));
var zNewSessionResponse = object({
  sessionId: zSessionId,
  modes: defaultOnError(zSessionModeState.nullish(), () => void 0),
  configOptions: defaultOnError(vecSkipError(zSessionConfigOption).nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zLoadSessionResponse = object({
  modes: defaultOnError(zSessionModeState.nullish(), () => void 0),
  configOptions: defaultOnError(vecSkipError(zSessionConfigOption).nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionInfo = object({
  sessionId: zSessionId,
  cwd: string2(),
  additionalDirectories: defaultOnError(vecSkipError(string2()).optional(), () => []),
  title: defaultOnError(string2().nullish(), () => void 0),
  updatedAt: defaultOnError(string2().nullish(), () => void 0),
  archived: defaultOnError(boolean2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zListSessionsResponse = object({
  sessions: requiredDefaultOnError(vecSkipError(zSessionInfo), () => []),
  nextCursor: defaultOnError(string2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zDeleteSessionResponse = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zForkSessionResponse = object({
  sessionId: zSessionId,
  modes: defaultOnError(zSessionModeState.nullish(), () => void 0),
  configOptions: defaultOnError(vecSkipError(zSessionConfigOption).nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zRewindSessionResponse = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zArchiveSessionResponse = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zUnarchiveSessionResponse = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionStatus = union([
  literal("open"),
  literal("saved"),
  string2()
]);
var zSessionStatusResponse = object({
  status: zSessionStatus,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionOptionsResponse = object({
  modes: defaultOnError(zSessionModeState.nullish(), () => void 0),
  configOptions: defaultOnError(vecSkipError(zSessionConfigOption).nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSetSessionTitleResponse = object({
  title: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zResumeSessionResponse = object({
  modes: defaultOnError(zSessionModeState.nullish(), () => void 0),
  configOptions: defaultOnError(vecSkipError(zSessionConfigOption).nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCloseSessionResponse = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSetSessionModeResponse = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSetSessionConfigOptionResponse = object({
  configOptions: requiredDefaultOnError(vecSkipError(zSessionConfigOption), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zStopReason = union([
  literal("end_turn"),
  literal("max_tokens"),
  literal("max_turn_requests"),
  literal("refusal"),
  literal("cancelled")
]);
var zUsage = object({
  totalTokens: wideInt().gte(0),
  inputTokens: wideInt().gte(0),
  outputTokens: wideInt().gte(0),
  thoughtTokens: defaultOnError(wideInt().gte(0).nullish(), () => void 0),
  cachedReadTokens: defaultOnError(wideInt().gte(0).nullish(), () => void 0),
  cachedWriteTokens: defaultOnError(wideInt().gte(0).nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPromptResponse = object({
  stopReason: zStopReason,
  usage: defaultOnError(zUsage.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zExtResponse = unknown();
var zErrorCode = union([
  literal(-32700),
  literal(-32600),
  literal(-32601),
  literal(-32602),
  literal(-32603),
  literal(-32800),
  literal(-32e3),
  literal(-32002),
  literal(-32003),
  literal(-32004),
  int().min(-2147483648, {
    error: "Invalid value: Expected int32 to be >= -2147483648"
  }).max(2147483647, {
    error: "Invalid value: Expected int32 to be <= 2147483647"
  })
]);
var zError = object({
  code: zErrorCode,
  message: string2(),
  data: defaultOnError(unknown().optional(), () => void 0)
});
var zAgentResponse = union([
  object({
    id: zRequestId,
    result: union([
      zInitializeResponse,
      zAuthenticateResponse,
      zListProvidersResponse,
      zSetProviderResponse,
      zDisableProviderResponse,
      zLogoutResponse,
      zAuthStatusResponse,
      zQuotaStatusResponse,
      zNewSessionResponse,
      zLoadSessionResponse,
      zListSessionsResponse,
      zDeleteSessionResponse,
      zForkSessionResponse,
      zRewindSessionResponse,
      zArchiveSessionResponse,
      zUnarchiveSessionResponse,
      zSessionStatusResponse,
      zSessionOptionsResponse,
      zSetSessionTitleResponse,
      zResumeSessionResponse,
      zCloseSessionResponse,
      zSetSessionModeResponse,
      zSetSessionConfigOptionResponse,
      zPromptResponse,
      zExtResponse
    ])
  }),
  object({
    id: zRequestId,
    error: zError
  })
]);
var zMessageId = string2();
var zContentChunk = object({
  content: zContentBlock,
  messageId: defaultOnError(zMessageId.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zToolCall = object({
  toolCallId: zToolCallId,
  title: string2(),
  name: defaultOnError(string2().nullish(), () => void 0),
  kind: defaultOnError(zToolKind.optional(), () => void 0),
  status: defaultOnError(zToolCallStatus.optional(), () => void 0),
  content: defaultOnError(vecSkipError(zToolCallContent).optional(), () => []),
  locations: defaultOnError(vecSkipError(zToolCallLocation).optional(), () => []),
  rawInput: defaultOnError(unknown().optional(), () => void 0),
  rawOutput: defaultOnError(unknown().optional(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPlanEntryPriority = union([
  literal("high"),
  literal("medium"),
  literal("low")
]);
var zPlanEntryStatus = union([
  literal("pending"),
  literal("in_progress"),
  literal("completed")
]);
var zPlanEntry = object({
  content: string2(),
  priority: zPlanEntryPriority,
  status: zPlanEntryStatus,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPlan = object({
  entries: requiredDefaultOnError(vecSkipError(zPlanEntry), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPlanId = string2();
var zPlanItems = object({
  planId: zPlanId,
  entries: requiredDefaultOnError(vecSkipError(zPlanEntry), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPlanMarkdown = object({
  planId: zPlanId,
  content: string2(),
  path: defaultOnError(string2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPlanUpdateContent = union([
  zPlanItems.and(object({
    type: literal("items")
  })),
  zPlanMarkdown.and(object({
    type: literal("markdown")
  }))
]);
var zPlanUpdate = object({
  plan: zPlanUpdateContent,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPlanRemoved = object({
  planId: zPlanId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zUnstructuredCommandInput = object({
  hint: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAvailableCommandInput = zUnstructuredCommandInput;
var zAvailableCommand = object({
  name: string2(),
  description: string2(),
  input: defaultOnError(zAvailableCommandInput.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAvailableCommandsUpdate = object({
  availableCommands: requiredDefaultOnError(vecSkipError(zAvailableCommand), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCurrentModeUpdate = object({
  currentModeId: zSessionModeId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zConfigOptionUpdate = object({
  configOptions: requiredDefaultOnError(vecSkipError(zSessionConfigOption), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionInfoUpdate = object({
  title: defaultOnError(string2().nullish(), () => void 0),
  updatedAt: defaultOnError(string2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCost = object({
  amount: number2(),
  currency: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zUsageUpdate = object({
  used: wideInt().gte(0),
  size: wideInt().gte(0),
  cost: defaultOnError(zCost.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zNoticeSeverity = union([
  literal("info"),
  literal("warning"),
  literal("error"),
  string2()
]);
var zNotice = object({
  severity: zNoticeSeverity,
  title: string2().min(1),
  description: defaultOnError(string2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCompactionId = string2();
var zCompactionStatus = union([
  literal("in_progress"),
  literal("completed"),
  literal("failed"),
  literal("cancelled"),
  string2()
]);
var zCompactionUpdate = object({
  compactionId: zCompactionId,
  status: zCompactionStatus,
  summary: defaultOnError(vecSkipError(zContentBlock).nullish(), () => void 0),
  error: defaultOnError(string2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCompactionSummaryChunk = object({
  compactionId: zCompactionId,
  content: zContentBlock,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPromptSuggestion = object({
  prompt: array(zContentBlock).min(1),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPromptSuggestionsUpdate = object({
  suggestions: vecSkipError(zPromptSuggestion),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCursorId = string2();
var zCursorForkCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCursorRewindCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCursorCapabilities = object({
  fork: defaultOnError(zCursorForkCapabilities.nullish(), () => void 0),
  rewind: defaultOnError(zCursorRewindCapabilities.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCursorAnchorPosition = union([
  literal("before"),
  literal("after"),
  string2()
]);
var zCursorMessageAnchor = object({
  messageId: zMessageId,
  position: zCursorAnchorPosition,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCursorToolCallAnchor = object({
  toolCallId: zToolCallId,
  position: zCursorAnchorPosition,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCursorCompactionAnchor = object({
  compactionId: zCompactionId,
  position: zCursorAnchorPosition,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCursorAnchor = preserveCustomPayload(union([
  zCursorMessageAnchor.and(object({
    type: literal("user_message")
  })),
  zCursorMessageAnchor.and(object({
    type: literal("agent_message")
  })),
  zCursorMessageAnchor.and(object({
    type: literal("agent_thought")
  })),
  zCursorMessageAnchor.and(object({
    type: literal("session_message")
  })),
  zCursorToolCallAnchor.and(object({
    type: literal("tool_call")
  })),
  zCursorCompactionAnchor.and(object({
    type: literal("compaction")
  })),
  excludeKnownTags(object({
    type: string2()
  }), "type", [
    "agent_message",
    "agent_thought",
    "compaction",
    "session_message",
    "tool_call",
    "user_message"
  ])
]), "type", [
  "agent_message",
  "agent_thought",
  "compaction",
  "session_message",
  "tool_call",
  "user_message"
]);
var zCursorUpdate = object({
  cursorId: zCursorId,
  capabilities: defaultOnError(zCursorCapabilities.nullish(), () => void 0),
  anchor: zCursorAnchor.nullish(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionRewound = object({
  cursorId: zCursorId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionCancelCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSubagentSessionCapabilities = object({
  cancel: defaultOnError(zSessionCancelCapabilities.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zRunningStateUpdate = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zErrorStopReason = object({
  error: defaultOnError(zError.nullish(), () => void 0)
});
var zIdleStateUpdate = defaultOnErrorOptionalStringTag(preserveCustomPayload(intersection(union([
  object({
    stopReason: literal("end_turn")
  }),
  object({
    stopReason: literal("max_tokens")
  }),
  object({
    stopReason: literal("max_turn_requests")
  }),
  object({
    stopReason: literal("refusal")
  }),
  object({
    stopReason: literal("cancelled")
  }),
  zErrorStopReason.and(object({
    stopReason: literal("error")
  })),
  excludeKnownTags(object({
    stopReason: string2()
  }), "stopReason", [
    "cancelled",
    "end_turn",
    "error",
    "max_tokens",
    "max_turn_requests",
    "refusal"
  ]),
  object({
    stopReason: _null3().optional()
  })
]), object({
  usage: defaultOnError(zUsage.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0),
  stopReason: defaultOnError(string2().nullish(), () => void 0)
})), "stopReason", [
  "cancelled",
  "end_turn",
  "error",
  "max_tokens",
  "max_turn_requests",
  "refusal"
]), "stopReason");
var zRequiresActionStateUpdate = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zUnknownStateUpdate = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zStateUpdate = preserveCustomPayload(union([
  zRunningStateUpdate.and(object({
    state: literal("running")
  })),
  zIdleStateUpdate.and(object({
    state: literal("idle")
  })),
  zRequiresActionStateUpdate.and(object({
    state: literal("requires_action")
  })),
  zUnknownStateUpdate.and(object({
    state: literal("unknown")
  })),
  excludeKnownTags(object({
    state: string2()
  }), "state", ["idle", "requires_action", "running", "unknown"])
]), "state", ["idle", "requires_action", "running", "unknown"]);
var zSubagentUpdate = object({
  sessionId: zSessionId,
  title: defaultOnError(string2().nullish(), () => void 0),
  description: defaultOnError(string2().nullish(), () => void 0),
  capabilities: defaultOnError(zSubagentSessionCapabilities.nullish(), () => void 0),
  state: defaultOnError(zStateUpdate.nullish(), () => void 0),
  cwd: string2().nullish(),
  additionalDirectories: array(string2()).nullish(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionMessage = object({
  messageId: zMessageId,
  senderSessionId: defaultOnError(zSessionId.nullish(), () => void 0),
  recipientSessionId: defaultOnError(zSessionId.nullish(), () => void 0),
  senderMessageId: defaultOnError(zMessageId.nullish(), () => void 0),
  recipientMessageId: defaultOnError(zMessageId.nullish(), () => void 0),
  content: defaultOnError(vecSkipError(zContentBlock).nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionMessageChunk = object({
  messageId: zMessageId,
  content: zContentBlock,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionUpdate = union([
  zContentChunk.and(object({
    sessionUpdate: literal("user_message_chunk")
  })),
  zContentChunk.and(object({
    sessionUpdate: literal("agent_message_chunk")
  })),
  zContentChunk.and(object({
    sessionUpdate: literal("agent_thought_chunk")
  })),
  zToolCall.and(object({
    sessionUpdate: literal("tool_call")
  })),
  zToolCallUpdate.and(object({
    sessionUpdate: literal("tool_call_update")
  })),
  zPlan.and(object({
    sessionUpdate: literal("plan")
  })),
  zPlanUpdate.and(object({
    sessionUpdate: literal("plan_update")
  })),
  zPlanRemoved.and(object({
    sessionUpdate: literal("plan_removed")
  })),
  zAvailableCommandsUpdate.and(object({
    sessionUpdate: literal("available_commands_update")
  })),
  zCurrentModeUpdate.and(object({
    sessionUpdate: literal("current_mode_update")
  })),
  zConfigOptionUpdate.and(object({
    sessionUpdate: literal("config_option_update")
  })),
  zSessionInfoUpdate.and(object({
    sessionUpdate: literal("session_info_update")
  })),
  zUsageUpdate.and(object({
    sessionUpdate: literal("usage_update")
  })),
  zNotice.and(object({
    sessionUpdate: literal("notice")
  })),
  zCompactionUpdate.and(object({
    sessionUpdate: literal("compaction_update")
  })),
  zCompactionSummaryChunk.and(object({
    sessionUpdate: literal("compaction_summary_chunk")
  })),
  zPromptSuggestionsUpdate.and(object({
    sessionUpdate: literal("prompt_suggestions_update")
  })),
  zCursorUpdate.and(object({
    sessionUpdate: literal("cursor_update")
  })),
  zSessionRewound.and(object({
    sessionUpdate: literal("session_rewound")
  })),
  zSubagentUpdate.and(object({
    sessionUpdate: literal("subagent_update")
  })),
  zSessionMessage.and(object({
    sessionUpdate: literal("session_message")
  })),
  zSessionMessageChunk.and(object({
    sessionUpdate: literal("session_message_chunk")
  }))
]);
var zSessionNotification = object({
  sessionId: zSessionId,
  update: zSessionUpdate,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCompleteElicitationNotification = object({
  elicitationId: zElicitationId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAuthStatusUpdateNotification = object({
  state: zAuthState,
  accounts: defaultOnError(vecSkipError(zAuthAccount).optional(), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zQuotaStatusUpdateNotification = object({
  pools: requiredDefaultOnError(vecSkipError(zQuotaPool), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zExtNotification = unknown();
var zAgentNotification = object({
  method: string2(),
  params: union([
    zSessionNotification,
    zCompleteElicitationNotification,
    zAuthStatusUpdateNotification,
    zQuotaStatusUpdateNotification,
    zExtNotification
  ]).nullish()
});
var zFileSystemCapabilities = object({
  readTextFile: defaultOnError(boolean2().optional().default(false), () => false),
  writeTextFile: defaultOnError(boolean2().optional().default(false), () => false),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCompactionCapabilities = record(string2(), unknown());
var zBooleanConfigOptionCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionConfigOptionsCapabilities = object({
  boolean: defaultOnError(zBooleanConfigOptionCapabilities.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zNoticeCapabilities = record(string2(), unknown());
var zPromptSuggestionsImageCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPromptSuggestionsAudioCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPromptSuggestionsEmbeddedContextCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPromptSuggestionsCapabilities = object({
  image: defaultOnError(zPromptSuggestionsImageCapabilities.nullish(), () => void 0),
  audio: defaultOnError(zPromptSuggestionsAudioCapabilities.nullish(), () => void 0),
  embeddedContext: defaultOnError(zPromptSuggestionsEmbeddedContextCapabilities.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionCursorsCapabilities = record(string2(), unknown());
var zSessionRewindCapabilities = record(string2(), unknown());
var zClientSessionCapabilities = object({
  compaction: defaultOnError(zCompactionCapabilities.nullish(), () => void 0),
  configOptions: defaultOnError(zSessionConfigOptionsCapabilities.nullish(), () => void 0),
  notices: defaultOnError(zNoticeCapabilities.nullish(), () => void 0),
  promptSuggestions: defaultOnError(zPromptSuggestionsCapabilities.nullish(), () => void 0),
  cursors: defaultOnError(zSessionCursorsCapabilities.nullish(), () => void 0),
  rewind: defaultOnError(zSessionRewindCapabilities.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSubagentCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPlanCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAuthCapabilities = object({
  terminal: defaultOnError(boolean2().optional().default(false), () => false),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zElicitationFormCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zElicitationUrlCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zElicitationCapabilities = object({
  form: defaultOnError(zElicitationFormCapabilities.nullish(), () => void 0),
  url: defaultOnError(zElicitationUrlCapabilities.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zClientCapabilities = object({
  fs: defaultOnError(zFileSystemCapabilities.optional().default({ readTextFile: false, writeTextFile: false }), () => ({ readTextFile: false, writeTextFile: false })),
  terminal: defaultOnError(boolean2().optional().default(false), () => false),
  session: defaultOnError(zClientSessionCapabilities.nullish(), () => void 0),
  subagents: defaultOnError(zSubagentCapabilities.nullish(), () => void 0),
  plan: defaultOnError(zPlanCapabilities.nullish(), () => void 0),
  auth: defaultOnError(zAuthCapabilities.optional().default({ terminal: false }), () => ({ terminal: false })),
  elicitation: defaultOnError(zElicitationCapabilities.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zInitializeRequest = object({
  protocolVersion: zProtocolVersion,
  clientCapabilities: defaultOnError(zClientCapabilities.optional().default({
    fs: { readTextFile: false, writeTextFile: false },
    terminal: false,
    auth: { terminal: false }
  }), () => ({
    fs: { readTextFile: false, writeTextFile: false },
    terminal: false,
    auth: { terminal: false }
  })),
  clientInfo: defaultOnError(zImplementation.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAuthenticateRequest = object({
  methodId: zAuthMethodId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zListProvidersRequest = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSetProviderRequest = object({
  providerId: zProviderId,
  apiType: zLlmProtocol,
  baseUrl: string2(),
  headers: record(string2(), string2()).optional(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zDisableProviderRequest = object({
  providerId: zProviderId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zLogoutRequest = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAuthStatusRequest = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zQuotaStatusRequest = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zHttpHeader = object({
  name: string2(),
  value: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zMcpServerHttp = object({
  name: string2(),
  url: string2(),
  headers: defaultOnNull(array(zHttpHeader), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zMcpServerSse = object({
  name: string2(),
  url: string2(),
  headers: defaultOnNull(array(zHttpHeader), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zMcpServerAcp = object({
  name: string2(),
  serverId: zMcpServerAcpId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zMcpServerStdio = object({
  name: string2(),
  command: string2(),
  args: defaultOnNull(array(string2()), () => []),
  env: defaultOnNull(array(zEnvVariable), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zMcpServer = union([
  zMcpServerHttp.and(object({
    type: literal("http")
  })),
  zMcpServerSse.and(object({
    type: literal("sse")
  })),
  zMcpServerAcp.and(object({
    type: literal("acp")
  })),
  untaggedFallback(zMcpServerStdio, "type", { allowed: ["stdio"] })
]);
var zSystemPromptMode = union([
  literal("append"),
  literal("override"),
  string2()
]);
var zSystemPrompt = object({
  mode: zSystemPromptMode,
  content: array(zContentBlock),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zInitialSessionConfigOption = intersection(union([
  object({
    type: literal("boolean"),
    value: boolean2()
  }),
  untaggedFallback(object({
    value: zSessionConfigValueId
  }), "type", { reserved: ["boolean"] })
]), object({
  configId: zSessionConfigId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
}));
var zNewSessionRequest = object({
  cwd: string2(),
  additionalDirectories: defaultOnNull(array(string2()), () => []).optional(),
  mcpServers: defaultOnNull(array(zMcpServer), () => []),
  systemPrompt: zSystemPrompt.nullish(),
  configOptions: defaultOnNull(array(zInitialSessionConfigOption), () => []).optional(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zLoadSessionRequest = object({
  mcpServers: defaultOnNull(array(zMcpServer), () => []),
  cwd: string2(),
  additionalDirectories: defaultOnNull(array(string2()), () => []).optional(),
  sessionId: zSessionId,
  systemPrompt: zSystemPrompt.nullish(),
  configOptions: defaultOnNull(array(zInitialSessionConfigOption), () => []).optional(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionArchiveFilter = union([
  literal("exclude"),
  literal("include"),
  literal("only"),
  string2()
]);
var zListSessionsRequest = object({
  cwd: string2().nullish(),
  cursor: string2().nullish(),
  archived: zSessionArchiveFilter.nullish(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zDeleteSessionRequest = object({
  sessionId: zSessionId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zForkSessionRequest = object({
  sessionId: zSessionId,
  cursorId: zCursorId.nullish(),
  cwd: string2(),
  additionalDirectories: defaultOnNull(array(string2()), () => []).optional(),
  mcpServers: defaultOnNull(array(zMcpServer), () => []).optional(),
  systemPrompt: zSystemPrompt.nullish(),
  configOptions: defaultOnNull(array(zInitialSessionConfigOption), () => []).optional(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zRewindSessionRequest = object({
  sessionId: zSessionId,
  cursorId: zCursorId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zArchiveSessionRequest = object({
  sessionId: zSessionId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zUnarchiveSessionRequest = object({
  sessionId: zSessionId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionStatusRequest = object({
  sessionId: zSessionId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionOptionsRequest = object({
  cwd: string2(),
  additionalDirectories: defaultOnNull(array(string2()), () => []).optional(),
  sessionId: zSessionId.nullish(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSetSessionTitleRequest = object({
  sessionId: zSessionId,
  title: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zResumeSessionRequest = object({
  sessionId: zSessionId,
  cwd: string2(),
  additionalDirectories: defaultOnNull(array(string2()), () => []).optional(),
  mcpServers: defaultOnNull(array(zMcpServer), () => []).optional(),
  systemPrompt: zSystemPrompt.nullish(),
  configOptions: defaultOnNull(array(zInitialSessionConfigOption), () => []).optional(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCloseSessionRequest = object({
  sessionId: zSessionId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSetSessionModeRequest = object({
  sessionId: zSessionId,
  modeId: zSessionModeId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSetSessionConfigOptionRequest = intersection(union([
  object({
    type: literal("boolean"),
    value: boolean2()
  }),
  untaggedFallback(object({
    value: zSessionConfigValueId
  }), "type", { reserved: ["boolean"] })
]), object({
  sessionId: zSessionId,
  configId: zSessionConfigId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
}));
var zPromptRequest = object({
  sessionId: zSessionId,
  prompt: array(zContentBlock),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zClientRequest = object({
  id: zRequestId,
  method: string2(),
  params: union([
    zInitializeRequest,
    zAuthenticateRequest,
    zListProvidersRequest,
    zSetProviderRequest,
    zDisableProviderRequest,
    zLogoutRequest,
    zAuthStatusRequest,
    zQuotaStatusRequest,
    zNewSessionRequest,
    zLoadSessionRequest,
    zListSessionsRequest,
    zDeleteSessionRequest,
    zForkSessionRequest,
    zRewindSessionRequest,
    zArchiveSessionRequest,
    zUnarchiveSessionRequest,
    zSessionStatusRequest,
    zSessionOptionsRequest,
    zSetSessionTitleRequest,
    zResumeSessionRequest,
    zCloseSessionRequest,
    zSetSessionModeRequest,
    zSetSessionConfigOptionRequest,
    zPromptRequest,
    zExtRequest
  ]).nullish()
});
var zWriteTextFileResponse = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zReadTextFileResponse = object({
  content: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSelectedPermissionOutcome = object({
  optionId: zPermissionOptionId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zRequestPermissionOutcome = union([
  object({
    outcome: literal("cancelled")
  }),
  zSelectedPermissionOutcome.and(object({
    outcome: literal("selected")
  }))
]);
var zRequestPermissionResponse = object({
  outcome: zRequestPermissionOutcome,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCreateTerminalResponse = object({
  terminalId: zTerminalId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zTerminalExitStatus = object({
  exitCode: defaultOnError(int().gte(0).max(4294967295, {
    error: "Invalid value: Expected uint32 to be <= 4294967295"
  }).nullish(), () => void 0),
  signal: defaultOnError(string2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zTerminalOutputResponse = object({
  output: string2(),
  truncated: boolean2(),
  exitStatus: defaultOnError(zTerminalExitStatus.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zReleaseTerminalResponse = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zWaitForTerminalExitResponse = object({
  exitCode: defaultOnError(int().gte(0).max(4294967295, {
    error: "Invalid value: Expected uint32 to be <= 4294967295"
  }).nullish(), () => void 0),
  signal: defaultOnError(string2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zKillTerminalResponse = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zElicitationContentValue = union([
  string2(),
  wideInt(),
  number2(),
  boolean2(),
  array(string2())
]);
var zElicitationAcceptAction = object({
  content: record(string2(), zElicitationContentValue).nullish()
});
var zCreateElicitationResponse = preserveCustomPayload(intersection(union([
  zElicitationAcceptAction.and(object({
    action: literal("accept")
  })),
  object({
    action: literal("decline")
  }),
  object({
    action: literal("cancel")
  }),
  excludeKnownTags(object({
    action: string2()
  }), "action", ["accept", "cancel", "decline"])
]), object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
})), "action", ["accept", "cancel", "decline"]);
var zMcpError = looseObject({
  code: int().min(-2147483648, {
    error: "Invalid value: Expected int32 to be >= -2147483648"
  }).max(2147483647, {
    error: "Invalid value: Expected int32 to be <= 2147483647"
  }),
  message: string2(),
  data: unknown().optional()
});
var zMessageMcpResponse = union([
  object({
    result: unknown(),
    _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
  }),
  object({
    error: zMcpError,
    _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
  })
]);
var zClientResponse = union([
  object({
    id: zRequestId,
    result: union([
      zWriteTextFileResponse,
      zReadTextFileResponse,
      zRequestPermissionResponse,
      zCreateTerminalResponse,
      zTerminalOutputResponse,
      zReleaseTerminalResponse,
      zWaitForTerminalExitResponse,
      zKillTerminalResponse,
      zCreateElicitationResponse,
      zMessageMcpResponse,
      zExtResponse
    ])
  }),
  object({
    id: zRequestId,
    error: zError
  })
]);
var zCancelNotification = object({
  sessionId: zSessionId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zMessageMcpNotification = object({
  serverId: zMcpServerAcpId,
  requestId: zMcpRequestId,
  method: string2(),
  params: record(string2(), unknown()).nullish(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zClientNotification = object({
  method: string2(),
  params: union([zCancelNotification, zMessageMcpNotification, zExtNotification]).nullish()
});
var zCancelRequestNotification = object({
  requestId: zRequestId,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zInitializeProxyRequest = zInitializeRequest;
var zProxySuccessorRequest = object({
  method: string2(),
  params: unknown().optional(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zProxyRequest = object({
  id: zRequestId,
  method: string2(),
  params: union([zInitializeProxyRequest, zProxySuccessorRequest]).nullish()
});
var zInitializeProxyResponse = zInitializeResponse;
var zProxySuccessorResponse = unknown();
var zProxyResponse = union([
  object({
    id: zRequestId,
    result: union([zInitializeProxyResponse, zProxySuccessorResponse])
  }),
  object({
    id: zRequestId,
    error: zError
  })
]);
var zProxySuccessorNotification = object({
  method: string2(),
  params: unknown().optional(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zProxyNotification = object({
  method: string2(),
  params: zProxySuccessorNotification.nullish()
});

// node_modules/.pnpm/@agentclientprotocol+sdk@2.15.0_zod@4.6.7/node_modules/@agentclientprotocol/sdk/dist/core/app-handlers.js
function parseParams(parser, params) {
  if (!parser) {
    return params;
  }
  if (typeof parser === "function") {
    return parser(params);
  }
  return parser.parse(params);
}
function sharedParamsParser(parser) {
  const results = /* @__PURE__ */ new WeakMap();
  return {
    /** Parses the params and shares the result with `parse`. */
    parseAndShare(params) {
      const result2 = parser.parse(params);
      results.set(params, result2);
      return result2;
    },
    /**
     * Returns the result shared for the params, or parses them when there is
     * none.
     */
    parse(params) {
      return results.get(params) ?? parser.parse(params);
    }
  };
}
function registerAppRequest(builder, spec, context, handler, serializeResponse, lifecycle) {
  const handle = async (params, responder, cx, method) => {
    try {
      const response = await handler(context(params, cx, responder.signal, responder.id, method));
      const sentResponse = serializeResponse ? serializeResponse(response) : response;
      lifecycle?.beforeResponse(params, sentResponse, cx);
      await responder.respond(sentResponse);
    } catch (error2) {
      lifecycle?.onError(cx, error2);
      throw error2;
    }
  };
  if (spec.method === "*") {
    builder.withFallbackHandler({
      handleMessage: async (message, cx) => {
        if (message.kind !== "request")
          return Handled.no(message);
        await handle(message.params, message.responder, cx, message.method);
        return Handled.yes();
      }
    });
  } else {
    builder.onReceiveRequest(spec.method, (params) => parseParams(spec.params, params), (params, responder, cx) => handle(params, responder, cx, spec.method));
  }
}
function registerAppNotification(builder, spec, context, handler) {
  if (spec.method === "*") {
    builder.withFallbackHandler({
      handleMessage: async (message, cx) => {
        if (message.kind !== "notification")
          return Handled.no(message);
        await handler(context(message.params, cx, cx.signal, message.method));
        return Handled.yes();
      }
    });
  } else {
    builder.onReceiveNotification(spec.method, (params) => parseParams(spec.params, params), (params, cx) => handler(context(params, cx, cx.signal, spec.method)));
  }
}

// node_modules/.pnpm/@agentclientprotocol+sdk@2.15.0_zod@4.6.7/node_modules/@agentclientprotocol/sdk/dist/core/connection-access.js
var connectionContextOf = /* @__PURE__ */ Symbol("connectionContextOf");

// node_modules/.pnpm/@agentclientprotocol+sdk@2.15.0_zod@4.6.7/node_modules/@agentclientprotocol/sdk/dist/v1/bindings.js
var initializedConnections = /* @__PURE__ */ new WeakSet();
function agentInitializationGate(enabled) {
  return {
    handleMessage(message, cx) {
      if (message.kind !== "request" || !enabled() || initializedConnections.has(cx)) {
        return Handled.no(message);
      }
      if (message.method !== AGENT_METHODS.initialize) {
        return message.responder.respondWithError(RequestError.invalidRequest(void 0, `ACP connection must be initialized before '${message.method}'`)).then(() => Handled.yes());
      }
      const { responder } = message;
      return Handled.no({
        ...message,
        responder: new RequestResponder(responder.id, (result2) => {
          if ("result" in result2) {
            initializedConnections.add(cx);
          }
          return responder.respondWithResult(result2);
        }, responder.signal)
      });
    },
    describe: () => "agent-initialization"
  };
}
function emptyObjectResponse(response) {
  return response ?? {};
}
function isStream(value) {
  return typeof value === "object" && value !== null && "readable" in value && "writable" in value;
}
function memoryStreamPair() {
  const leftToRight = new TransformStream();
  const rightToLeft = new TransformStream();
  return [
    {
      readable: rightToLeft.readable,
      writable: leftToRight.writable
    },
    {
      readable: leftToRight.readable,
      writable: rightToLeft.writable
    }
  ];
}
var startActiveSession = /* @__PURE__ */ Symbol("startActiveSession");
var AcpContext = class {
  cx;
  currentRequestId;
  /** @internal */
  constructor(cx, currentRequestId) {
    this.cx = cx;
    this.currentRequestId = currentRequestId;
  }
  /**
   * JSON-RPC id of the request currently being handled.
   *
   * This is `undefined` for notification handlers and for contexts created
   * outside an inbound request, such as `connect(...)` and `connectWith(...)`.
   */
  get requestId() {
    return this.currentRequestId;
  }
  /** @internal */
  get connectionContext() {
    return this.cx;
  }
  /** @hidden SDK helpers use this to identify the connection. */
  [connectionContextOf]() {
    return this.cx;
  }
  /** @internal */
  sendRequest(method, params, mapResponse, options) {
    return this.cx.sendRequest(method, params, mapResponse, options);
  }
  /** @internal */
  sendNotification(method, params) {
    return this.cx.sendNotification(method, params);
  }
  /** @internal */
  addDynamicHandler(handler) {
    return this.cx.addDynamicHandler(handler);
  }
};
var AgentContext = class _AgentContext extends AcpContext {
  constructor(cx, requestId) {
    super(cx, requestId);
  }
  /** @internal */
  static create(cx, requestId) {
    return new _AgentContext(cx, requestId);
  }
  /**
   * Executes a command in a new client terminal.
   *
   * Returns a handle for reading output, waiting for exit, killing the command,
   * and releasing the terminal. Check the client's terminal capability first.
   * Use `await using` or call `release()` when finished.
   */
  async createTerminal(params, options) {
    const response = await this.request(CLIENT_METHODS.terminal_create, params, options);
    return TerminalHandle.create(response.terminalId, params.sessionId, this.connectionContext);
  }
  request(method, params, options) {
    const spec = clientRequestSpecsByMethod[method];
    return this.sendRequest(method, params, spec?.mapResponse, options);
  }
  notify(method, params) {
    return this.sendNotification(method, params);
  }
};
var ClientContext = class _ClientContext extends AcpContext {
  constructor(cx, requestId) {
    super(cx, requestId);
  }
  /** @internal */
  static create(cx, requestId) {
    return new _ClientContext(cx, requestId);
  }
  /** @internal */
  [startActiveSession](params, options) {
    return this.sendRequest(AGENT_METHODS.session_new, params, (response) => this.attachSession(response), options);
  }
  buildSession(cwdOrRequest) {
    if (typeof cwdOrRequest === "string") {
      return SessionBuilder.create(this, {
        cwd: cwdOrRequest,
        mcpServers: []
      });
    }
    return SessionBuilder.create(this, cwdOrRequest);
  }
  /**
   * Builds active-session helpers around a `session/new` response.
   */
  attachSession(response) {
    const updates = new AsyncQueue();
    const closeSignal = this.connectionContext.signal;
    const failUpdatesOnClose = () => {
      updates.fail(closeSignal.reason ?? new Error("ACP connection closed"));
    };
    if (closeSignal.aborted) {
      failUpdatesOnClose();
    } else {
      closeSignal.addEventListener("abort", failUpdatesOnClose);
    }
    const sessionRegistration = sessionUpdateRouter(this.connectionContext).attach(response, updates);
    const closeRegistration = new HandlerRegistration(() => {
      closeSignal.removeEventListener("abort", failUpdatesOnClose);
    });
    return ActiveSession.create(this, response, updates, [
      sessionRegistration,
      closeRegistration
    ]);
  }
  request(method, params, options) {
    const spec = agentRequestSpecsByMethod[method];
    return treatSessionNotFoundAsSuccess(method, this.sendRequest(method, params, spec?.mapResponse, options), () => spec?.mapResponse ? spec.mapResponse({}) : {});
  }
  notify(method, params) {
    return this.sendNotification(method, params);
  }
};
var AcpConnectionHandle = class {
  connection;
  constructor(connection) {
    this.connection = connection;
  }
  get signal() {
    return this.connection.signal;
  }
  get closed() {
    return this.connection.closed;
  }
  close(error2) {
    this.connection.close(error2);
  }
};
var AgentConnectionHandle = class extends AcpConnectionHandle {
  connectHandlers;
  client;
  didStartConnectHandlers = false;
  constructor(connection, connectHandlers = []) {
    super(connection);
    this.connectHandlers = connectHandlers;
    this.client = AgentContext.create(connection.getContext());
  }
  /** @internal */
  startConnectHandlers() {
    if (this.didStartConnectHandlers) {
      return;
    }
    this.didStartConnectHandlers = true;
    runConnectHandlers(this, this.connectHandlers);
  }
};
var ClientConnectionHandle = class extends AcpConnectionHandle {
  connectHandlers;
  agent;
  didStartConnectHandlers = false;
  constructor(connection, connectHandlers = []) {
    super(connection);
    this.connectHandlers = connectHandlers;
    this.agent = ClientContext.create(connection.getContext());
  }
  /** @internal */
  startConnectHandlers() {
    if (this.didStartConnectHandlers) {
      return;
    }
    this.didStartConnectHandlers = true;
    runConnectHandlers(this, this.connectHandlers);
  }
};
function agentConnection(connection, connectHandlers = []) {
  return new AgentConnectionHandle(connection, connectHandlers);
}
function clientConnection(connection, connectHandlers = []) {
  return new ClientConnectionHandle(connection, connectHandlers);
}
var AsyncQueue = class {
  values = [];
  waiters = [];
  failed = false;
  failure;
  enqueue(value) {
    if (this.failed) {
      return;
    }
    const waiter = this.waiters.shift();
    if (waiter) {
      waiter.resolve(value);
    } else {
      this.values.push({ kind: "value", value });
    }
  }
  reject(error2) {
    if (this.failed) {
      return;
    }
    if (this.waiters.length > 0) {
      for (const waiter of this.waiters.splice(0)) {
        waiter.reject(error2);
      }
      return;
    }
    this.values.push({ kind: "error", error: error2 });
  }
  clearErrors() {
    this.values = this.values.filter((entry) => entry.kind === "value");
  }
  fail(error2) {
    if (this.failed) {
      return;
    }
    this.failed = true;
    this.failure = error2;
    for (const waiter of this.waiters.splice(0)) {
      waiter.reject(error2);
    }
  }
  next() {
    if (this.values.length > 0) {
      const entry = this.values.shift();
      if (entry.kind === "error") {
        return Promise.reject(entry.error);
      }
      return Promise.resolve(entry.value);
    }
    if (this.failed) {
      return Promise.reject(this.failure);
    }
    return new Promise((resolve, reject) => {
      this.waiters.push({ resolve, reject });
    });
  }
};
function cloneNewSessionRequest(request) {
  return {
    ...request,
    additionalDirectories: request.additionalDirectories ? [...request.additionalDirectories] : void 0,
    mcpServers: [...request.mcpServers]
  };
}
var SessionBuilder = class _SessionBuilder {
  cx;
  request;
  constructor(cx, request) {
    this.cx = cx;
    this.request = cloneNewSessionRequest(request);
  }
  /** @internal */
  static create(cx, request) {
    return new _SessionBuilder(cx, request);
  }
  /**
   * Returns the `session/new` request that will be sent.
   *
   * The returned object is a defensive copy, so mutating it does not change the
   * builder.
   */
  toRequest() {
    return cloneNewSessionRequest(this.request);
  }
  /**
   * Replaces the additional workspace roots for this session.
   *
   * `additionalDirectories` expand the session's file-system scope without
   * changing `cwd`. Each path should be absolute.
   */
  withAdditionalDirectories(additionalDirectories) {
    this.request = {
      ...this.request,
      additionalDirectories: [...additionalDirectories]
    };
    return this;
  }
  /**
   * Adds one MCP server to the `session/new` request.
   */
  withMcpServer(mcpServer) {
    this.request = {
      ...this.request,
      mcpServers: [...this.request.mcpServers, mcpServer]
    };
    return this;
  }
  /**
   * Starts the session and returns an `ActiveSession` for prompting and reading
   * updates.
   *
   * Call `dispose()` on the returned session when you no longer need update
   * routing, or use `withSession(...)` to scope disposal automatically.
   */
  async start(options) {
    return this.cx[startActiveSession](this.toRequest(), options);
  }
  /**
   * Starts the session, runs `op`, and disposes the active-session update
   * routing when `op` finishes or throws.
   */
  async withSession(op) {
    const session = await this.start();
    try {
      return await op(session);
    } finally {
      session.dispose();
    }
  }
};
var ActiveSession = class _ActiveSession {
  cx;
  sessionResponse;
  updates;
  registrations;
  constructor(cx, sessionResponse, updates, registrations) {
    this.cx = cx;
    this.sessionResponse = sessionResponse;
    this.updates = updates;
    this.registrations = registrations;
  }
  /** @internal */
  static create(cx, sessionResponse, updates, registrations) {
    return new _ActiveSession(cx, sessionResponse, updates, registrations);
  }
  /**
   * Session ID returned by `session/new`.
   */
  get sessionId() {
    return this.sessionResponse.sessionId;
  }
  /**
   * Mode state returned when the session was created, if the agent provided it.
   */
  get modes() {
    return this.sessionResponse.modes;
  }
  /**
   * Metadata returned when the session was created.
   */
  get meta() {
    return this.sessionResponse._meta;
  }
  /**
   * Full response returned by `session/new`.
   */
  get newSessionResponse() {
    return this.sessionResponse;
  }
  /**
   * Sends a prompt to this session.
   *
   * Strings are converted to one text content block. A single content block is
   * wrapped in an array. The returned promise resolves with the final
   * `PromptResponse`, and the same completion is also queued as a `stop`
   * message for `nextUpdate()`.
   */
  prompt(prompt2, options) {
    this.updates.clearErrors();
    const response = this.cx.request(AGENT_METHODS.session_prompt, {
      sessionId: this.sessionId,
      prompt: this.promptBlocks(prompt2)
    }, options);
    void response.then((value) => {
      this.updates.enqueue({
        kind: "stop",
        response: value,
        stopReason: value.stopReason
      });
    }, (error2) => {
      this.updates.reject(error2);
    });
    return response;
  }
  /**
   * Reads the next update or stop message for this session.
   */
  nextUpdate() {
    return this.updates.next();
  }
  /**
   * Reads text chunks until the current prompt turn stops.
   *
   * Only `agent_message_chunk` updates with text content are appended. Other
   * update types are ignored by this helper; use `nextUpdate()` when you need
   * tool calls, plans, or the final `PromptResponse`.
   */
  async readText() {
    let output = "";
    for (; ; ) {
      const message = await this.nextUpdate();
      if (message.kind === "stop") {
        return output;
      }
      const { update } = message;
      if (update.sessionUpdate === "agent_message_chunk" && update.content.type === "text") {
        output += update.content.text;
      }
    }
  }
  /**
   * Stops routing updates to this active-session helper.
   *
   * This does not close the ACP session on the agent. Use `ClientContext`
   * session lifecycle methods when the protocol session itself should be closed
   * or deleted.
   */
  dispose() {
    for (const registration of this.registrations.splice(0)) {
      registration.dispose();
    }
    this.updates.fail(new Error("Active session disposed"));
  }
  /**
   * Supports explicit resource management with `using`.
   */
  [Symbol.dispose]() {
    this.dispose();
  }
  promptBlocks(prompt2) {
    if (typeof prompt2 === "string") {
      return [{ type: "text", text: prompt2 }];
    }
    if (Array.isArray(prompt2)) {
      return prompt2;
    }
    return [prompt2];
  }
};
function requestSpec(method, params, mapResponse) {
  return {
    method,
    // Match Rust's empty-payload handling without bypassing required fields.
    params: (value) => parseParams(params, value ?? {}),
    mapResponse
  };
}
function notificationSpec(method, params) {
  return { method, params };
}
function specsByMethod(specs) {
  const byMethod = {};
  for (const spec of Object.values(specs)) {
    byMethod[spec.method] = spec;
  }
  return byMethod;
}
var agentRequestSpecs = {
  initialize: requestSpec(AGENT_METHODS.initialize, zInitializeRequest),
  newSession: requestSpec(AGENT_METHODS.session_new, zNewSessionRequest),
  loadSession: requestSpec(AGENT_METHODS.session_load, zLoadSessionRequest, emptyObjectResponse),
  unstable_forkSession: requestSpec(AGENT_METHODS.session_fork, zForkSessionRequest),
  unstable_rewindSession: requestSpec(AGENT_METHODS.session_rewind, zRewindSessionRequest, emptyObjectResponse),
  listSessions: requestSpec(AGENT_METHODS.session_list, zListSessionsRequest),
  deleteSession: requestSpec(AGENT_METHODS.session_delete, zDeleteSessionRequest, emptyObjectResponse),
  unstable_archiveSession: requestSpec(AGENT_METHODS.session_archive, zArchiveSessionRequest, emptyObjectResponse),
  unstable_unarchiveSession: requestSpec(AGENT_METHODS.session_unarchive, zUnarchiveSessionRequest, emptyObjectResponse),
  unstable_sessionStatus: requestSpec(AGENT_METHODS.session_status, zSessionStatusRequest),
  unstable_sessionOptions: requestSpec(AGENT_METHODS.session_options, zSessionOptionsRequest),
  setSessionTitle: requestSpec(AGENT_METHODS.session_set_title, zSetSessionTitleRequest),
  resumeSession: requestSpec(AGENT_METHODS.session_resume, zResumeSessionRequest),
  closeSession: requestSpec(AGENT_METHODS.session_close, zCloseSessionRequest, emptyObjectResponse),
  setSessionMode: requestSpec(AGENT_METHODS.session_set_mode, zSetSessionModeRequest, emptyObjectResponse),
  setSessionConfigOption: requestSpec(AGENT_METHODS.session_set_config_option, zSetSessionConfigOptionRequest),
  authenticate: requestSpec(AGENT_METHODS.authenticate, zAuthenticateRequest, emptyObjectResponse),
  unstable_listProviders: requestSpec(AGENT_METHODS.providers_list, zListProvidersRequest),
  unstable_setProvider: requestSpec(AGENT_METHODS.providers_set, zSetProviderRequest, emptyObjectResponse),
  unstable_disableProvider: requestSpec(AGENT_METHODS.providers_disable, zDisableProviderRequest, emptyObjectResponse),
  logout: requestSpec(AGENT_METHODS.logout, zLogoutRequest, emptyObjectResponse),
  authStatus: requestSpec(AGENT_METHODS.auth_status, zAuthStatusRequest, (response) => zAuthStatusResponse.parse(response)),
  unstable_quotaStatus: requestSpec(AGENT_METHODS.quota_status, zQuotaStatusRequest, (response) => zQuotaStatusResponse.parse(response)),
  prompt: requestSpec(AGENT_METHODS.session_prompt, zPromptRequest)
};
var agentNotificationSpecs = {
  cancel: notificationSpec(AGENT_METHODS.session_cancel, zCancelNotification),
  unstable_messageMcp: notificationSpec(AGENT_METHODS.mcp_message, zMessageMcpNotification)
};
var clientRequestSpecs = {
  requestPermission: requestSpec(CLIENT_METHODS.session_request_permission, zRequestPermissionRequest),
  writeTextFile: requestSpec(CLIENT_METHODS.fs_write_text_file, zWriteTextFileRequest, emptyObjectResponse),
  readTextFile: requestSpec(CLIENT_METHODS.fs_read_text_file, zReadTextFileRequest),
  createTerminal: requestSpec(CLIENT_METHODS.terminal_create, zCreateTerminalRequest),
  terminalOutput: requestSpec(CLIENT_METHODS.terminal_output, zTerminalOutputRequest),
  releaseTerminal: requestSpec(CLIENT_METHODS.terminal_release, zReleaseTerminalRequest, emptyObjectResponse),
  waitForTerminalExit: requestSpec(CLIENT_METHODS.terminal_wait_for_exit, zWaitForTerminalExitRequest),
  killTerminal: requestSpec(CLIENT_METHODS.terminal_kill, zKillTerminalRequest, emptyObjectResponse),
  createElicitation: requestSpec(CLIENT_METHODS.elicitation_create, zCreateElicitationRequest),
  unstable_messageMcp: requestSpec(CLIENT_METHODS.mcp_message, zMessageMcpRequest)
};
var sessionUpdateParser = sharedParamsParser(zSessionNotification);
var clientNotificationSpecs = {
  sessionUpdate: notificationSpec(CLIENT_METHODS.session_update, sessionUpdateParser),
  completeElicitation: notificationSpec(CLIENT_METHODS.elicitation_complete, zCompleteElicitationNotification),
  authStatusUpdate: notificationSpec(CLIENT_METHODS.auth_status_update, zAuthStatusUpdateNotification),
  unstable_quotaStatusUpdate: notificationSpec(CLIENT_METHODS.quota_status_update, zQuotaStatusUpdateNotification)
};
var agentRequestSpecsByMethod = specsByMethod(agentRequestSpecs);
var agentNotificationSpecsByMethod = specsByMethod(agentNotificationSpecs);
var clientRequestSpecsByMethod = specsByMethod(clientRequestSpecs);
var clientNotificationSpecsByMethod = specsByMethod(clientNotificationSpecs);
function agentRequestContext(params, client3, signal, requestId, method) {
  return {
    method,
    params,
    requestId,
    signal,
    client: client3
  };
}
function agentNotificationContext(params, client3, signal, method) {
  return {
    method,
    params,
    signal,
    client: client3
  };
}
function clientRequestContext(params, agent2, signal, requestId, method) {
  return {
    method,
    params,
    requestId,
    signal,
    agent: agent2
  };
}
function clientNotificationContext(params, agent2, signal, method) {
  return {
    method,
    params,
    signal,
    agent: agent2
  };
}
var SessionUpdateRouter = class {
  activeSessions = /* @__PURE__ */ new Map();
  handleMessage(message) {
    if (message.kind !== "notification" || message.method !== CLIENT_METHODS.session_update) {
      return Handled.no(message);
    }
    const notification = sessionUpdateParser.parseAndShare(message.params);
    const update = {
      kind: "session_update",
      notification,
      update: notification.update
    };
    const activeSessions = this.activeSessions.get(notification.sessionId);
    if (activeSessions && activeSessions.size > 0) {
      for (const session of activeSessions) {
        session.enqueue(update);
      }
    }
    return Handled.no(message);
  }
  attach(response, updates) {
    const sessions = this.activeSessions.get(response.sessionId) ?? /* @__PURE__ */ new Set();
    sessions.add(updates);
    this.activeSessions.set(response.sessionId, sessions);
    return new HandlerRegistration(() => {
      sessions.delete(updates);
      if (sessions.size === 0) {
        this.activeSessions.delete(response.sessionId);
      }
    });
  }
};
var sessionUpdateRouters = /* @__PURE__ */ new WeakMap();
function sessionUpdateRouter(cx) {
  let router = sessionUpdateRouters.get(cx);
  if (!router) {
    router = new SessionUpdateRouter();
    sessionUpdateRouters.set(cx, router);
  }
  return router;
}
function runConnectHandlers(connection, handlers2) {
  for (const handler of handlers2) {
    let result2;
    try {
      result2 = handler(connection);
    } catch (error2) {
      connection.close(error2);
      throw error2;
    }
    void Promise.resolve(result2).catch((error2) => {
      connection.close(error2);
    });
  }
}
var appBuilder = /* @__PURE__ */ Symbol("appBuilder");
var runAgentConnectHandlers = /* @__PURE__ */ Symbol("runAgentConnectHandlers");
var runClientConnectHandlers = /* @__PURE__ */ Symbol("runClientConnectHandlers");
var AgentApp = class {
  builder = Connection.builder();
  connectHandlers = [];
  fallbackKinds = /* @__PURE__ */ new Set();
  hasInitializeHandler = false;
  constructor(options = {}) {
    this.builder.withHandler(agentInitializationGate(() => this.hasInitializeHandler));
    if (options.name) {
      this.builder.name(options.name);
    }
  }
  /** @internal */
  [appBuilder]() {
    return this.builder;
  }
  /** @internal */
  [runAgentConnectHandlers](connection) {
    runConnectHandlers(connection, this.connectHandlers);
  }
  connect(target, options = {}) {
    return this.connectConnection(target, options).connection;
  }
  /**
   * Connects this agent app to a stream or client app for the lifetime of `op`.
   *
   * The callback receives an `AgentContext` for calling client-side methods.
   * When `op` resolves or rejects, the connection is closed.
   */
  connectWith(target, op) {
    const { rawConnection, connection } = this.connectConnection(target);
    return rawConnection.runUntil(() => op(connection.client));
  }
  /**
   * Registers a handler that runs when this agent app opens a connection.
   *
   * Use this for connection-scoped work that needs to call client-side ACP
   * methods outside an inbound request handler, or to set up per-connection
   * state that the request handlers use.
   *
   * Handlers are called synchronously in registration order and are not
   * awaited. A handler that throws or rejects closes the connection. When they
   * are called depends on who opens the connection:
   *
   * - `connect(...)` and `connectWith(...)` call them before the connection
   *   handles its first inbound message, and so does the experimental
   *   `AgentProtocolRouter`'s `connect(...)` when it routes to this app. Only
   *   the work a handler does before its first `await` is guaranteed to come
   *   first.
   * - The experimental `AcpServer` calls them after the client has completed
   *   `initialize`, so messages they send cannot replace the initialize
   *   response. Request handlers, including `initialize`, can run before them.
   */
  onConnect(handler) {
    this.connectHandlers.push(handler);
    return this;
  }
  onRequest(method, handlerOrParams, handler) {
    if (method === "*") {
      if (handler)
        throw new Error("Wildcard handlers receive raw params; omit the parser.");
      if (this.fallbackKinds.has("request"))
        throw new Error("A request fallback is already registered.");
      this.fallbackKinds.add("request");
      return this.request({ method }, handlerOrParams);
    }
    if (handler) {
      return this.request({ method, params: handlerOrParams }, handler);
    }
    const spec = agentRequestSpecsByMethod[method];
    if (!spec) {
      throw new Error(`Unknown ACP request method '${method}'. Pass a params parser for custom methods.`);
    }
    if (method === AGENT_METHODS.initialize) {
      this.hasInitializeHandler = true;
    }
    return this.request(spec, handlerOrParams);
  }
  onNotification(method, handlerOrParams, handler) {
    if (method === "*") {
      if (handler)
        throw new Error("Wildcard handlers receive raw params; omit the parser.");
      if (this.fallbackKinds.has("notification"))
        throw new Error("A notification fallback is already registered.");
      this.fallbackKinds.add("notification");
      return this.notification({ method }, handlerOrParams);
    }
    if (handler) {
      return this.notification({ method, params: handlerOrParams }, handler);
    }
    const spec = agentNotificationSpecsByMethod[method];
    if (!spec) {
      throw new Error(`Unknown ACP notification method '${method}'. Pass a params parser for custom methods.`);
    }
    return this.notification(spec, handlerOrParams);
  }
  request(spec, handler) {
    registerAppRequest(this.builder, spec, (params, cx, signal, requestId, method) => agentRequestContext(params, AgentContext.create(cx, requestId), signal, requestId, method), handler, spec.mapResponse);
    return this;
  }
  notification(spec, handler) {
    registerAppNotification(this.builder, spec, (params, cx, signal, method) => agentNotificationContext(params, AgentContext.create(cx), signal, method), handler);
    return this;
  }
  connectConnection(target, options = {}) {
    if (isStream(target)) {
      const state2 = this.openStreamConnection(target);
      if (!options.deferConnectHandlers) {
        this[runAgentConnectHandlers](state2.connection);
      }
      return state2;
    }
    const [thisStream, peerStream] = memoryStreamPair();
    const peerRawConnection = target[appBuilder]().connect(peerStream);
    const peerConnection = clientConnection(peerRawConnection);
    const state = this.openStreamConnection(thisStream);
    void state.rawConnection.closed.then(() => peerRawConnection.closeFromPeer());
    void peerRawConnection.closed.then(() => state.rawConnection.closeFromPeer());
    try {
      target[runClientConnectHandlers](peerConnection);
      this[runAgentConnectHandlers](state.connection);
    } catch (error2) {
      peerConnection.close(error2);
      state.connection.close(error2);
      throw error2;
    }
    return state;
  }
  openStreamConnection(stream) {
    const rawConnection = this.builder.connect(stream);
    return {
      rawConnection,
      connection: agentConnection(rawConnection, this.connectHandlers)
    };
  }
};
function client(options) {
  return new ClientApp(options);
}
var ClientApp = class {
  builder = Connection.builder();
  connectHandlers = [];
  fallbackKinds = /* @__PURE__ */ new Set();
  constructor(options = {}) {
    if (options.name) {
      this.builder.name(options.name);
    }
    this.builder.withHandler({
      handleMessage: (message, cx) => sessionUpdateRouter(cx).handleMessage(message),
      describe: () => "client-session-update-router"
    });
  }
  /** @internal */
  [appBuilder]() {
    return this.builder;
  }
  /** @internal */
  [runClientConnectHandlers](connection) {
    runConnectHandlers(connection, this.connectHandlers);
  }
  connect(target) {
    return this.connectConnection(target).connection;
  }
  /**
   * Connects this client app to a stream or agent app for the lifetime of `op`.
   *
   * The callback receives a `ClientContext` for calling agent-side methods.
   * When `op` resolves or rejects, the connection is closed.
   */
  connectWith(target, op) {
    const { rawConnection, connection } = this.connectConnection(target);
    return rawConnection.runUntil(() => op(connection.agent));
  }
  /**
   * Registers a handler that runs when this client app opens a connection.
   *
   * Use this for connection-scoped work that needs to call agent-side ACP
   * methods outside an inbound request handler.
   */
  onConnect(handler) {
    this.connectHandlers.push(handler);
    return this;
  }
  onRequest(method, handlerOrParams, handler) {
    if (method === "*") {
      if (handler)
        throw new Error("Wildcard handlers receive raw params; omit the parser.");
      if (this.fallbackKinds.has("request"))
        throw new Error("A request fallback is already registered.");
      this.fallbackKinds.add("request");
      return this.request({ method }, handlerOrParams);
    }
    if (handler) {
      return this.request({ method, params: handlerOrParams }, handler);
    }
    const spec = clientRequestSpecsByMethod[method];
    if (!spec) {
      throw new Error(`Unknown ACP request method '${method}'. Pass a params parser for custom methods.`);
    }
    return this.request(spec, handlerOrParams);
  }
  onNotification(method, handlerOrParams, handler) {
    if (method === "*") {
      if (handler)
        throw new Error("Wildcard handlers receive raw params; omit the parser.");
      if (this.fallbackKinds.has("notification"))
        throw new Error("A notification fallback is already registered.");
      this.fallbackKinds.add("notification");
      return this.notification({ method }, handlerOrParams);
    }
    if (handler) {
      return this.notification({ method, params: handlerOrParams }, handler);
    }
    const spec = clientNotificationSpecsByMethod[method];
    if (!spec) {
      throw new Error(`Unknown ACP notification method '${method}'. Pass a params parser for custom methods.`);
    }
    return this.notification(spec, handlerOrParams);
  }
  request(spec, handler) {
    registerAppRequest(this.builder, spec, (params, cx, signal, requestId, method) => clientRequestContext(params, ClientContext.create(cx, requestId), signal, requestId, method), handler, spec.mapResponse);
    return this;
  }
  notification(spec, handler) {
    registerAppNotification(this.builder, spec, (params, cx, signal, method) => clientNotificationContext(params, ClientContext.create(cx), signal, method), handler);
    return this;
  }
  connectConnection(target) {
    if (isStream(target)) {
      const state2 = this.openStreamConnection(target);
      this[runClientConnectHandlers](state2.connection);
      return state2;
    }
    const [thisStream, peerStream] = memoryStreamPair();
    const peerRawConnection = target[appBuilder]().connect(peerStream);
    const peerConnection = agentConnection(peerRawConnection);
    const state = this.openStreamConnection(thisStream);
    void state.rawConnection.closed.then(() => peerRawConnection.closeFromPeer());
    void peerRawConnection.closed.then(() => state.rawConnection.closeFromPeer());
    try {
      target[runAgentConnectHandlers](peerConnection);
      this[runClientConnectHandlers](state.connection);
    } catch (error2) {
      peerConnection.close(error2);
      state.connection.close(error2);
      throw error2;
    }
    return state;
  }
  openStreamConnection(stream) {
    const rawConnection = this.builder.connect(stream);
    return {
      rawConnection,
      connection: clientConnection(rawConnection, this.connectHandlers)
    };
  }
};
var TerminalHandle = class _TerminalHandle {
  /**
   * Terminal identifier returned by `terminal/create`.
   */
  id;
  sessionId;
  connection;
  constructor(id, sessionId, conn) {
    this.id = id;
    this.sessionId = sessionId;
    this.connection = conn;
  }
  /** @internal */
  static create(id, sessionId, conn) {
    return new _TerminalHandle(id, sessionId, conn);
  }
  /**
   * Gets the current terminal output without waiting for the command to exit.
   */
  currentOutput() {
    return this.connection.sendRequest(CLIENT_METHODS.terminal_output, {
      sessionId: this.sessionId,
      terminalId: this.id
    });
  }
  /**
   * Waits for the terminal command to complete and returns its exit status.
   */
  waitForExit() {
    return this.connection.sendRequest(CLIENT_METHODS.terminal_wait_for_exit, {
      sessionId: this.sessionId,
      terminalId: this.id
    });
  }
  /**
   * Kills the terminal command without releasing the terminal.
   *
   * The terminal remains valid after killing, allowing you to:
   * - Get the final output with `currentOutput()`
   * - Check the exit status
   * - Release the terminal when done
   *
   * Useful for implementing timeouts or cancellation.
   */
  kill() {
    return this.connection.sendRequest(CLIENT_METHODS.terminal_kill, {
      sessionId: this.sessionId,
      terminalId: this.id
    }, emptyObjectResponse);
  }
  /**
   * Releases the terminal and frees all associated resources.
   *
   * If the command is still running, it will be killed.
   * After release, the terminal ID becomes invalid and cannot be used
   * with other terminal methods.
   *
   * Tool calls that already reference this terminal will continue to
   * display its output.
   *
   * **Important:** Always call this method when done with the terminal.
   */
  release() {
    return this.connection.sendRequest(CLIENT_METHODS.terminal_release, {
      sessionId: this.sessionId,
      terminalId: this.id
    }, emptyObjectResponse);
  }
  /**
   * Releases the terminal when used with `await using`.
   */
  async [Symbol.asyncDispose]() {
    await this.release();
  }
};

// node_modules/.pnpm/@agentclientprotocol+sdk@2.15.0_zod@4.6.7/node_modules/@agentclientprotocol/sdk/dist/v1/methods.js
var methods = {
  agent: {
    initialize: AGENT_METHODS.initialize,
    authenticate: AGENT_METHODS.authenticate,
    logout: AGENT_METHODS.logout,
    auth: {
      status: AGENT_METHODS.auth_status
    },
    quota: {
      status: AGENT_METHODS.quota_status
    },
    providers: {
      list: AGENT_METHODS.providers_list,
      set: AGENT_METHODS.providers_set,
      disable: AGENT_METHODS.providers_disable
    },
    session: {
      new: AGENT_METHODS.session_new,
      load: AGENT_METHODS.session_load,
      list: AGENT_METHODS.session_list,
      delete: AGENT_METHODS.session_delete,
      fork: AGENT_METHODS.session_fork,
      rewind: AGENT_METHODS.session_rewind,
      archive: AGENT_METHODS.session_archive,
      unarchive: AGENT_METHODS.session_unarchive,
      status: AGENT_METHODS.session_status,
      options: AGENT_METHODS.session_options,
      setTitle: AGENT_METHODS.session_set_title,
      resume: AGENT_METHODS.session_resume,
      close: AGENT_METHODS.session_close,
      setMode: AGENT_METHODS.session_set_mode,
      setConfigOption: AGENT_METHODS.session_set_config_option,
      prompt: AGENT_METHODS.session_prompt,
      cancel: AGENT_METHODS.session_cancel
    },
    mcp: {
      message: AGENT_METHODS.mcp_message
    }
  },
  client: {
    session: {
      requestPermission: CLIENT_METHODS.session_request_permission,
      update: CLIENT_METHODS.session_update
    },
    fs: {
      writeTextFile: CLIENT_METHODS.fs_write_text_file,
      readTextFile: CLIENT_METHODS.fs_read_text_file
    },
    terminal: {
      create: CLIENT_METHODS.terminal_create,
      output: CLIENT_METHODS.terminal_output,
      release: CLIENT_METHODS.terminal_release,
      waitForExit: CLIENT_METHODS.terminal_wait_for_exit,
      kill: CLIENT_METHODS.terminal_kill
    },
    mcp: {
      message: CLIENT_METHODS.mcp_message
    },
    elicitation: {
      create: CLIENT_METHODS.elicitation_create,
      complete: CLIENT_METHODS.elicitation_complete
    },
    auth: {
      statusUpdate: CLIENT_METHODS.auth_status_update
    },
    quota: {
      statusUpdate: CLIENT_METHODS.quota_status_update
    }
  },
  protocol: {
    cancelRequest: PROTOCOL_METHODS.cancel_request
  }
};

// node_modules/.pnpm/@agentclientprotocol+sdk@2.15.0_zod@4.6.7/node_modules/@agentclientprotocol/sdk/dist/v1/acp.js
function ndJsonStream2(output, input, options) {
  return ndJsonStream(output, input, options);
}

// relay/src/env.mts
var env = process.env;

// relay/src/options.mts
var TUNING = ["model_config", "speed"];
var isReserved = (id, category) => !TUNING.includes(String(category)) || id === "mode" || id === "model";
var envObject = (name, fail2) => {
  try {
    return JSON.parse(env[name] || "{}");
  } catch {
    return fail2(`${name} is not a JSON object`);
  }
};
var currentModel = (option) => option && "currentValue" in option && typeof option.currentValue === "string" ? option.currentValue : void 0;
var modelSuffix = (option) => {
  const name = currentModel(option);
  return name === void 0 ? "" : ` for ${name}`;
};
var noOption = (configId, forModel) => `the agent offers no ${configId} option${forModel}`;
var refusedOption = (wanted, because) => `the agent refused ${wanted.configId} ${String(wanted.value)}: ${because}`;
var checkSelect = (fail2, wanted, choices) => {
  const values = choices.flatMap((o) => "options" in o ? o.options : [o]).map((o) => o.value);
  if (!values.includes(wanted.value))
    fail2(`the agent offers ${wanted.configId} ${values.join(", ")}${wanted.forModel}, not ${String(wanted.value)}`);
};
var reservedMessage = (configId, settable) => `${configId} is not an option a config line sets: only ones that tune the model, ${settable.length > 0 ? `such as ${settable.join(", ")}` : "and the agent offers none"}. config: ${configId}= drops it.`;
var tuneOne = async (surface, configId, value) => {
  const option = surface.find(configId);
  if (option?.reserved) surface.fail(reservedMessage(configId, surface.settable()));
  if (option === void 0) {
    const title = `${noOption(configId, surface.forModel)}, so this run goes without it; it offers ${surface.settable().join(", ") || "none"}. config: ${configId}= drops it.`;
    surface.warn(title);
    return;
  }
  await surface.set(configId, value);
};
var tune = async (surface, options, extra) => {
  for (const [configId, value] of Object.entries(options)) await tuneOne(surface, configId, value);
  for (const [configId, value] of Object.entries(extra)) await surface.set(configId, value);
};
var readTuning = (shell) => {
  const modeId = env.RELAY_AGENT_MODE;
  const extra = envObject("RELAY_CONFIG", shell.fail);
  const options = envObject("RELAY_OPTIONS", shell.fail);
  return { modeId, options, extra };
};

// relay/src/client-v1-config.mts
var applyMode = (link, modeId, offered) => {
  const listed = offered?.availableModes.map((mode) => mode.id) ?? [];
  if (listed.length > 0 && !listed.includes(modeId)) return link.shell.fail(`the agent offers modes ${listed.join(", ")}, not ${modeId}`);
  return link.ctx.request(methods.agent.session.setMode, { sessionId: link.sessionId, modeId }).catch((error2) => link.shell.fail(`the agent refused mode ${modeId}: ${link.shell.reason(error2)}`));
};
var sendOption = async (link, tuned, wanted) => {
  const option = tuned.configOptions.find((o) => o.id === wanted.configId);
  if (option !== void 0 && "currentValue" in option && option.currentValue === wanted.value) return;
  const set = await link.ctx.request(methods.agent.session.setConfigOption, {
    sessionId: link.sessionId,
    configId: wanted.configId,
    value: wanted.value
  }).catch((error2) => link.shell.fail(refusedOption(wanted, link.shell.reason(error2))));
  tuned.configOptions = set.configOptions ?? tuned.configOptions;
};
var setOption = async (link, tuned, wanted) => {
  const { configId, value, forModel } = wanted;
  if (typeof value !== "string") link.shell.fail(`${configId} must be a string`);
  const option = tuned.configOptions.find((o) => o.id === configId);
  if (option === void 0) link.shell.fail(noOption(configId, forModel));
  if (option?.type === "select") checkSelect(link.shell.fail, wanted, option.options);
  await sendOption(link, tuned, wanted);
};
var surfaceOf = (link, tuned, wanted) => ({
  fail: link.shell.fail,
  forModel: wanted.forModel,
  find: (configId) => {
    const option = tuned.configOptions.find((o) => o.id === configId);
    return option && { reserved: isReserved(option.id, option.category) };
  },
  settable: () => tuned.configOptions.filter((o) => !isReserved(o.id, o.category)).map((o) => o.id),
  warn: (title) => {
    if (wanted.first) link.shell.out({ sessionId: link.sessionId, update: { sessionUpdate: "notice", severity: "warning", title } });
  },
  set: (configId, value) => setOption(link, tuned, { configId, value, forModel: wanted.forModel })
});
var configure = async (link, tuning, session) => {
  const { modeId, options, extra } = tuning;
  if (modeId) await applyMode(link, modeId, session.opened.modes);
  const tuned = { configOptions: session.opened.configOptions ?? [] };
  const model = env.RELAY_MODEL;
  if (model) await sendOption(link, tuned, { configId: "model", value: model, forModel: "" });
  const forModel = modelSuffix(tuned.configOptions.find((o) => o.id === "model"));
  await tune(surfaceOf(link, tuned, { forModel, first: session.first }), options, extra);
  if (modeId && Object.keys(options).length > 0) await applyMode(link, modeId, session.opened.modes);
  return tuned.configOptions;
};

// relay/src/session.mts
import { setTimeout as setTimeout2 } from "node:timers/promises";
var startupInfoOf = (opened) => {
  if (typeof opened !== "object" || opened === null) return void 0;
  const meta2 = opened._meta;
  if (typeof meta2 !== "object" || meta2 === null) return void 0;
  const piAcp = meta2.piAcp;
  if (typeof piAcp !== "object" || piAcp === null) return void 0;
  const startupInfo = piAcp.startupInfo;
  return typeof startupInfo === "string" && startupInfo ? startupInfo : void 0;
};
var noteBanner = (banners, sessionId, opened) => {
  const startupInfo = startupInfoOf(opened);
  if (startupInfo) banners.set(sessionId, { text: startupInfo, seen: "" });
};
var dropBanner = (banners, notification) => {
  const banner = banners.get(notification.sessionId);
  const update = notification.update;
  if (!banner || update.sessionUpdate !== "agent_message_chunk" || update.content.type !== "text") return false;
  const seen = banner.seen + update.content.text;
  if (!banner.text.startsWith(seen)) {
    banners.delete(notification.sessionId);
    return false;
  }
  if (seen === banner.text) banners.delete(notification.sessionId);
  else banner.seen = seen;
  return true;
};
var JSON_RPC_INTERNAL_ERROR = -32603;
var SESSION_NOT_FOUND = -32002;
var AUTH_REQUIRED = -32e3;
var codeOf = (error2) => error2?.code;
var rpcCode = (error2) => {
  const code = codeOf(error2);
  return typeof code === "number" ? code : JSON_RPC_INTERNAL_ERROR;
};
var howToForget = (offered) => {
  if (offered?.archive) return "archived";
  return offered?.delete ? "deleted" : void 0;
};
var forgetSession = async (shell, sessionId, offered, call) => {
  const how = howToForget(offered);
  if (how === void 0) return shell.fail("the agent offers no way to delete or archive a session");
  const gone = await call(how).then(
    () => false,
    (error2) => {
      if (codeOf(error2) === SESSION_NOT_FOUND) return true;
      return shell.fail(`could not ${how === "archived" ? "archive" : "delete"} the session: ${shell.reason(error2)}`);
    }
  );
  shell.out({ relay: "forgotten", sessionId, how: gone ? "gone" : how });
  return shell.stop(0);
};
var NO_QUOTA = "the agent reports no quota over ACP";
var reportQuota = async (shell, ask2, open2) => {
  const read = () => ask2().catch((error2) => shell.fail(`could not read the quota: ${shell.reason(error2)}`));
  let { pools } = await read();
  if (pools.length === 0 && shell.quota === "session") {
    await openSession(shell, void 0, open2, open2);
    ({ pools } = await read());
  }
  shell.out({ relay: "quota", pools });
  return shell.stop(0);
};
var lostSession = (shell, error2) => {
  const message = shell.reason(error2);
  const rawData = error2?.data;
  const data = typeof rawData === "string" ? rawData : JSON.stringify(rawData ?? "");
  const heard = `${message} ${data}`;
  const lost = codeOf(error2) === SESSION_NOT_FOUND || /not found/i.test(heard) || heard.includes("Unknown sessionId");
  if (!lost) return shell.fail(`could not resume the session: ${message}`);
  shell.out({ relay: "session_lost", message });
  return process.exit(1);
};
var openSession = async (shell, resume, resumeIt, create) => resume ? await resumeIt(resume).catch((error2) => signedOut(error2) ? notSignedIn(shell, error2) : lostSession(shell, error2)) : await create().catch(
  (error2) => signedOut(error2) ? notSignedIn(shell, error2) : shell.fail(`could not start a session: ${shell.reason(error2)}`)
);
var signedOut = (error2) => codeOf(error2) === AUTH_REQUIRED && /auth/i.test(String(error2?.message ?? ""));
var notSignedIn = (shell, error2) => shell.fail(`the agent is not signed in (${shell.reason(error2)}): sign in with the harness's own CLI, then try again.`);

// relay/src/client-v1-state.mts
var failedPrompt = (run, sessionId, error2) => {
  const message = run.shell.reason(error2);
  for (const notification of run.toV2.promptFailed(sessionId, { code: rpcCode(error2), message })) run.shell.out(notification);
  return run.shell.end(message);
};
var printEnded = (run, sessionId, response) => {
  for (const notification of run.toV2.promptEnded(sessionId, response.stopReason, response.usage)) run.shell.out(notification);
};
var onUpdate = (run, params) => {
  const { shell, turn } = run;
  const heard = params.update;
  if (dropBanner(run.banners, params)) return;
  if (heard.sessionUpdate === "tool_call" || heard.sessionUpdate === "tool_call_update") shell.rememberToolCall(params.sessionId, heard);
  if (!turn.busy && heard.sessionUpdate === "agent_message_chunk") turn.spokeIdle = true;
  for (const notification of run.toV2.update(params))
    shell.out(turn.sentPrompt ? { ...notification, update: shell.savedUpdate(notification.update) } : notification);
};

// relay/src/client-v1-turns.mts
var prompted = (chat, text) => ({
  sessionId: chat.link.sessionId,
  prompt: [{ type: "text", text }, ...chat.images ? chat.run.shell.attached(text) : []]
});
var refused = (chat, text, error2) => {
  process.stderr.write(`acp relay: steer refused, queued: ${chat.run.shell.reason(error2)}
`);
  chat.queue.push(text);
};
var extensionSteer = async (chat, text) => {
  const { ctx, shell } = chat.run;
  if (!chat.run.turn.busy || chat.interrupt !== void 0) return void chat.queue.push(text);
  const reply = await ctx.request("_session/steering", prompted(chat, text)).catch((error2) => refused(chat, text, error2));
  if (reply === void 0) return;
  if (reply.outcome === "injected") return void shell.out({ relay: "steered" });
  if (reply.outcome === "startedNewTurn")
    await ctx.notify(methods.agent.session.cancel, { sessionId: chat.link.sessionId }).catch(() => {
    });
  chat.queue.push(text);
};
var steerByExtension = (chat, text) => chat.extensionSteers = chat.extensionSteers.then(() => extensionSteer(chat, text));
var steerByPrompt = async (chat, text) => {
  const { ctx, shell, turn } = chat.run;
  const response = await ctx.request(methods.agent.session.prompt, prompted(chat, text)).catch((error2) => refused(chat, text, error2));
  if (response === void 0 || response.stopReason === "cancelled") return;
  shell.out({ relay: "steered" });
  if (turn.spokeIdle) {
    chat.last = response;
    printEnded(chat.run, chat.link.sessionId, response);
  }
};
var steer = (chat, text) => {
  const done = (env.RELAY_STEER === "steering" ? steerByExtension(chat, text) : steerByPrompt(chat, text)).finally(
    () => chat.steering.delete(done)
  );
  chat.steering.add(done);
};
var listenForInbox = (chat) => {
  chat.run.shell.listen({
    steer: (text) => {
      if (chat.run.turn.busy && chat.interrupt === void 0 && env.RELAY_STEER) steer(chat, text);
      else chat.queue.push(text);
    },
    interrupt: (text) => {
      chat.interrupt = chat.interrupt === void 0 ? text : `${chat.interrupt}

${text}`;
      void chat.run.ctx.notify(methods.agent.session.cancel, { sessionId: chat.link.sessionId });
    }
  });
};
var reopen = async (chat) => {
  const { ctx, shell } = chat.run;
  const { sessionId } = chat.link;
  await ctx.request(methods.agent.session.close, { sessionId }).catch((error2) => shell.fail(`could not stop the interrupted step: ${shell.reason(error2)}`));
  const reopened = await ctx.request(methods.agent.session.resume, { sessionId, cwd: shell.cwd, mcpServers: [] }).catch((error2) => shell.fail(`could not reopen the session after an interrupt: ${shell.reason(error2)}`));
  chat.run.toV2.sessionOpened(sessionId, reopened);
  await configure(chat.link, chat.tuning, { opened: reopened, first: false });
};
var afterInterrupt = async (chat) => {
  chat.run.shell.out({ relay: "interrupted" });
  if (chat.reopens) await reopen(chat);
  chat.queue.unshift(chat.interrupt);
  chat.interrupt = void 0;
};
var promptOnce = async (chat, text) => {
  const { ctx, shell, toV2, turn } = chat.run;
  const { sessionId } = chat.link;
  shell.out({ relay: "steered" });
  for (const notification of toV2.promptStarted(sessionId)) shell.out(notification);
  turn.busy = true;
  turn.sentPrompt = true;
  turn.spokeIdle = false;
  const response = await ctx.request(methods.agent.session.prompt, prompted(chat, text)).catch((error2) => failedPrompt(chat.run, sessionId, error2));
  turn.busy = false;
  chat.last = response;
  printEnded(chat.run, sessionId, response);
  if (chat.interrupt !== void 0) await afterInterrupt(chat);
};
var converse = async (chat) => {
  while (chat.queue.length > 0 || chat.steering.size > 0) {
    if (chat.queue.length === 0) {
      await Promise.all(chat.steering);
      continue;
    }
    await promptOnce(chat, chat.queue.shift());
  }
};

// relay/src/ending.mts
import { spawnSync as spawnSync2 } from "node:child_process";

// relay/src/platform.mts
import { spawn as spawn2, spawnSync } from "node:child_process";
import { statSync } from "node:fs";

// node_modules/.pnpm/cross-spawn@8.0.0/node_modules/cross-spawn/src/index.js
import cp from "child_process";

// node_modules/.pnpm/cross-spawn@8.0.0/node_modules/cross-spawn/src/parse.js
import path2 from "path";

// node_modules/.pnpm/cross-spawn@8.0.0/node_modules/cross-spawn/src/util/command.js
import fs from "fs";
import path from "path";
import url2 from "url";

// node_modules/.pnpm/path-key@4.0.0/node_modules/path-key/index.js
function pathKey(options = {}) {
  const {
    env: env2 = process.env,
    platform: platform2 = process.platform
  } = options;
  if (platform2 !== "win32") {
    return "PATH";
  }
  return Object.keys(env2).reverse().find((key) => key.toUpperCase() === "PATH") || "Path";
}

// node_modules/.pnpm/cross-spawn@8.0.0/node_modules/cross-spawn/src/util/command.js
var isWin = process.platform === "win32";
var pathSeparatorRegExp = isWin ? /[\\/]/ : /\//;
var defaultPathExt = ".EXE;.CMD;.BAT;.COM";
function isUrl(value) {
  return value != null && typeof value === "object" && typeof value.href === "string" && typeof value.protocol === "string";
}
function getCwd(options) {
  if (isUrl(options.cwd)) {
    return options.cwd.protocol === "file:" ? url2.fileURLToPath(options.cwd.href) : null;
  }
  return options.cwd ?? process.cwd();
}
function getSearchDirs(command, cwd2, env2) {
  if (pathSeparatorRegExp.test(command)) {
    return [""];
  }
  const pathEnv = env2[pathKey({ env: env2 })] || process.env[pathKey()] || "";
  const pathEntries = pathEnv.split(path.delimiter);
  return isWin ? [cwd2, ...pathEntries] : pathEntries;
}
function getPathExt(env2) {
  const key = Object.keys(env2).find((name) => name.toUpperCase() === "PATHEXT");
  return (key && env2[key] || process.env.PATHEXT || defaultPathExt).split(path.delimiter);
}
function getExtensions(command, pathExt, withoutPathExt) {
  if (!isWin || withoutPathExt) {
    return [""];
  }
  return path.basename(command).includes(".") && pathExt[0] !== "" ? ["", ...pathExt] : pathExt;
}
function isExecutable(file, pathExt, withoutPathExt) {
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat || !stat.isFile()) {
    return false;
  }
  if (!isWin) {
    try {
      fs.accessSync(file, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  }
  return withoutPathExt || pathExt.some((ext) => ext === "" || file.toLowerCase().endsWith(ext.toLowerCase()));
}
function resolveCommandAttempt(parsed, withoutPathExt) {
  const cwd2 = getCwd(parsed.options);
  if (cwd2 == null) {
    return void 0;
  }
  const env2 = parsed.options.env || process.env;
  const pathExt = getPathExt(env2);
  const extensions = getExtensions(parsed.command, pathExt, withoutPathExt);
  for (const dir of getSearchDirs(parsed.command, cwd2, env2)) {
    const base = path.resolve(cwd2, dir.replace(/^"(.*)"$/, "$1"), parsed.command);
    const file = extensions.map((ext) => base + ext).find((candidate) => isExecutable(candidate, pathExt, withoutPathExt));
    if (file) {
      return file;
    }
  }
  return void 0;
}
function resolveCommand(parsed) {
  return resolveCommandAttempt(parsed) || resolveCommandAttempt(parsed, true);
}

// node_modules/.pnpm/cross-spawn@8.0.0/node_modules/cross-spawn/src/util/escape.js
var metaCharsRegExp = /([()\][!^"`<>&|;, *?])/g;
function escapePercent(arg) {
  return arg.replace(/%/g, "%%cd:~,%");
}
function quoteArgument(arg, escapedQuote) {
  let quoted = '"';
  let backslashes = 0;
  for (const char of arg) {
    if (char === "\\") {
      backslashes += 1;
      continue;
    }
    if (char === '"') {
      quoted += "\\".repeat(backslashes * 2) + escapedQuote;
    } else {
      quoted += "\\".repeat(backslashes) + char;
    }
    backslashes = 0;
  }
  return `${quoted}${"\\".repeat(backslashes * 2)}"`;
}
function escapeCommand(arg) {
  return `"${arg}"`;
}
function escapeArgument(arg) {
  arg = `${arg}`;
  arg = quoteArgument(arg, '\\"');
  arg = arg.replace(metaCharsRegExp, "^$1");
  arg = escapePercent(arg);
  return arg;
}
function escapeBatchArgument(arg) {
  arg = `${arg}`;
  arg = quoteArgument(arg, '""');
  arg = escapePercent(arg);
  return arg;
}

// node_modules/.pnpm/cross-spawn@8.0.0/node_modules/cross-spawn/src/util/validate.js
var lineBreakRegExp = /[\r\n]/;
var doubleQuoteRegExp = /"/;
var caretOrPercentRegExp = /[\^%]/;
var trailingDotOrWhitespaceRegExp = /[.\s]$/;
function createInvalidValueError(message) {
  return Object.assign(new TypeError(message), { code: "ERR_INVALID_ARG_VALUE" });
}
function assertValidCommand(command) {
  if (lineBreakRegExp.test(command)) {
    throw createInvalidValueError("The command cannot contain line breaks on Windows");
  }
  if (doubleQuoteRegExp.test(command)) {
    throw createInvalidValueError("The command cannot contain double quotes on Windows, pass its path without quotes");
  }
  if (caretOrPercentRegExp.test(command)) {
    throw createInvalidValueError("The command and the file it resolves to cannot contain ^ or % on Windows");
  }
  if (trailingDotOrWhitespaceRegExp.test(command)) {
    throw createInvalidValueError("The command cannot end with a dot or whitespace on Windows");
  }
}
function assertValidArgument(arg) {
  if (lineBreakRegExp.test(`${arg}`)) {
    throw createInvalidValueError("Arguments cannot contain line breaks when executed through cmd.exe");
  }
}

// node_modules/.pnpm/cross-spawn@8.0.0/node_modules/cross-spawn/src/util/shebang.js
var import_shebang_command = __toESM(require_shebang_command(), 1);
import fs2 from "fs";
function readShebang(command) {
  const size = 150;
  const buffer = Buffer.alloc(size);
  let fd;
  let bytesRead = 0;
  try {
    fd = fs2.openSync(command, "r");
    bytesRead = fs2.readSync(fd, buffer, 0, size, 0);
  } catch (e) {
  } finally {
    if (fd !== void 0) {
      try {
        fs2.closeSync(fd);
      } catch (e) {
      }
    }
  }
  return (0, import_shebang_command.default)(buffer.subarray(0, bytesRead).toString());
}

// node_modules/.pnpm/cross-spawn@8.0.0/node_modules/cross-spawn/src/parse.js
var isWin2 = process.platform === "win32";
var isExecutableRegExp = /\.(?:com|exe)$/i;
var isBatchFileRegExp = /\.(?:bat|cmd)$/i;
function resolveFiles(parsed) {
  parsed.commandFile = resolveCommand(parsed);
  parsed.executableFile = parsed.commandFile;
  const shebang = parsed.commandFile && readShebang(parsed.commandFile);
  if (shebang) {
    parsed.args.unshift(parsed.commandFile);
    parsed.command = shebang;
    parsed.executableFile = resolveCommand(parsed);
  }
}
function isBatchFile(file) {
  return Boolean(file) && isBatchFileRegExp.test(file);
}
function parseNonShell(parsed) {
  if (!isWin2) {
    return parsed;
  }
  assertValidCommand(parsed.command);
  resolveFiles(parsed);
  if (!parsed.commandFile) {
    return parsed;
  }
  [parsed.command, parsed.commandFile, parsed.executableFile].filter(Boolean).forEach((file) => assertValidCommand(file));
  const needsShell = !isExecutableRegExp.test(parsed.executableFile);
  if (parsed.options.forceShell || needsShell) {
    parsed.command = path2.normalize(parsed.command);
    parsed.args.forEach((arg) => assertValidArgument(arg));
    if (isBatchFile(parsed.executableFile)) {
      parsed.command = escapeCommand(parsed.executableFile);
      parsed.args = parsed.args.map((arg) => escapeBatchArgument(arg));
    } else {
      parsed.command = escapeCommand(parsed.command);
      parsed.args = parsed.args.map((arg) => escapeArgument(arg));
    }
    const shellCommand = [parsed.command].concat(parsed.args).join(" ");
    parsed.args = ["/d", "/q", "/e:on", "/v:off", "/s", "/c", `"${shellCommand}"`];
    parsed.command = process.env.comspec || "cmd.exe";
    parsed.options.windowsVerbatimArguments = true;
  }
  return parsed;
}
function parse2(command, args2, options) {
  if (args2 && !Array.isArray(args2)) {
    options = args2;
    args2 = null;
  }
  args2 = args2 ? args2.slice(0) : [];
  options = Object.assign({}, options);
  const parsed = {
    command,
    args: args2,
    options,
    commandFile: void 0,
    executableFile: void 0,
    original: {
      command,
      args: args2
    }
  };
  return options.shell ? parsed : parseNonShell(parsed);
}

// node_modules/.pnpm/cross-spawn@8.0.0/node_modules/cross-spawn/src/index.js
function spawn(command, args2, options) {
  const parsed = parse2(command, args2, options);
  return cp.spawn(parsed.command, parsed.args, parsed.options);
}

// hooks/harness/core/path.ts
var DEFAULT_PATHEXT = ".COM;.EXE;.BAT;.CMD";
var FALLBACK_EXTENSIONS = [".com", ".exe", ".bat", ".cmd"];
var WINDOWS_FOLDER = /^(?:[a-zA-Z]:[\\/]|\\\\)/;
var HAS_PATH_PREFIX = /^[a-zA-Z]:|[\\/]/;
var KNOWN_EXTENSION = /\.(com|exe|bat|cmd)$/i;
var windowsExtensions = (pathext) => {
  const parsed = (pathext || DEFAULT_PATHEXT).split(";").map((item) => item.trim().toLowerCase()).filter((item) => item.startsWith("."));
  return [...new Set(parsed.length > 0 ? parsed : FALLBACK_EXTENSIONS)];
};
var extensionOf = (file) => {
  const slash = Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\"));
  const base = file.slice(slash + 1);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot).toLowerCase() : "";
};
var windowsNames = (bin2, extensions) => {
  const ext = extensionOf(bin2);
  const named = ext !== "" && (extensions.includes(ext) || KNOWN_EXTENSION.test(bin2)) ? [bin2] : [];
  return [...named, ...extensions.filter((item) => item !== ext).map((item) => `${bin2}${item}`)];
};
var joinDir = (dir, name) => dir.endsWith("/") || dir.endsWith("\\") ? `${dir}${name}` : `${dir}${dir.includes("\\") ? "\\" : "/"}${name}`;
function pathCandidates(bin2, path3, pathext) {
  const isWindows = path3.includes(";") || pathext !== void 0 && WINDOWS_FOLDER.test(path3.trim().replace(/^"/, "")) || /^[a-zA-Z]:|\\/.test(bin2);
  if (!isWindows) {
    return path3.split(":").filter(Boolean).flatMap((dir) => [bin2, `${bin2}.exe`].map((name) => `${dir}/${name}`));
  }
  if (!bin2) return [];
  const names = windowsNames(bin2, windowsExtensions(pathext));
  if (HAS_PATH_PREFIX.test(bin2)) return names;
  const dirs = path3.split(";").map((dir) => dir.trim().replace(/^"(.*)"$/, "$1")).filter(Boolean);
  return dirs.flatMap((dir) => names.map((name) => joinDir(dir, name)));
}

// relay/src/platform.mts
var posix = {
  spawnHarness: (bin2, args2) => spawn2(bin2, args2, { stdio: ["pipe", "pipe", "inherit"], detached: true }),
  listsPidAndParent: { command: "ps", args: ["-A", "-o", "pid=,ppid="] },
  killTree: (pid) => {
    try {
      process.kill(-pid, "SIGTERM");
    } catch {
    }
  },
  treeAlive: (pid) => {
    try {
      process.kill(-pid, 0);
      return true;
    } catch {
      return false;
    }
  },
  stillRunning: (pids) => {
    if (pids.length === 0) return [];
    const ps = spawnSync("ps", ["-o", "pid=,stat=", "-p", pids.join(",")], { encoding: "utf8" });
    const still = [];
    for (const line of (ps.stdout ?? "").split("\n")) {
      const parts = line.trim().split(/\s+/);
      const pid = Number(parts[0]);
      const stat = parts[1] ?? "";
      if (!Number.isInteger(pid) || stat === "" || stat.includes("Z") || stat.includes("E")) continue;
      still.push(pid);
    }
    return still.sort((a, b) => a - b);
  }
};
var isFile = (file) => {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
};
var resolveCommand2 = (bin2) => {
  const path3 = process.env.PATH ?? process.env.Path ?? "";
  const pathext = process.env.PATHEXT ?? process.env.PathExt ?? ".COM;.EXE;.BAT;.CMD";
  const found = pathCandidates(bin2, path3, pathext).find(isFile);
  if (found === void 0) throw new Error(`${bin2} is not on PATH (PATHEXT ${pathext})`);
  return found;
};
var pidAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error2) {
    return error2.code === "EPERM";
  }
};
var defaultRunSync = (command, args2) => spawnSync(command, args2, { encoding: "utf8", windowsHide: true });
var createWin32 = (host = {}) => {
  const runSync = host.runSync ?? defaultRunSync;
  const alive = host.isPidAlive ?? pidAlive;
  return {
    spawnHarness: (bin2, args2) => spawn(resolveCommand2(bin2), args2, { stdio: ["pipe", "pipe", "inherit"], detached: false, windowsHide: true }),
    killTree: (pid, exited) => {
      if (!exited) runSync("taskkill", ["/T", "/F", "/PID", String(pid)]);
    },
    treeAlive: alive,
    stillRunning: (pids) => pids.filter(alive).sort((a, b) => a - b)
  };
};
var win32 = createWin32();
var platform = process.platform === "win32" ? win32 : posix;

// relay/src/processes.mts
var parsePairs = (listing) => {
  const parents = /* @__PURE__ */ new Map();
  for (const line of listing.split("\n")) {
    const parts = line.trim().split(/\s+/);
    const child = Number(parts[0]);
    const parent = Number(parts[1]);
    if (!Number.isInteger(child) || !Number.isInteger(parent)) continue;
    parents.set(child, parent);
  }
  return parents;
};
var descendantsOf = (parents, pid) => {
  const children = /* @__PURE__ */ new Map();
  for (const [child, parent] of parents) children.set(parent, [...children.get(parent) ?? [], child]);
  const found = [];
  const seen = /* @__PURE__ */ new Set([pid]);
  const queue = [pid];
  for (const parent of queue) {
    for (const child of children.get(parent) ?? []) {
      if (seen.has(child)) continue;
      seen.add(child);
      found.push(child);
      queue.push(child);
    }
  }
  return found;
};

// relay/src/ending.mts
var notice = (print, sessionId, title) => {
  if (sessionId === void 0 || title === void 0) return;
  print({ sessionId, update: { sessionUpdate: "notice", severity: "warning", title } });
};
var closeOutcome = async (sendClose) => {
  if (sendClose === void 0) return "unoffered";
  try {
    await sendClose();
    return "closed";
  } catch {
    return "failed";
  }
};
var warnClose = (print, sessionId, closed, timedOut) => {
  const title = timedOut || closed === "timeout" ? "The harness took more than 2 s to close its session, so processes it started may still be running." : closed === "failed" ? "The harness didn't close its session, so processes it started may still be running." : void 0;
  notice(print, sessionId, title);
};
var descendants = (pid) => {
  if (platform.listsPidAndParent === void 0) return [];
  const { command, args: args2 } = platform.listsPidAndParent;
  const listing = spawnSync2(command, args2, { encoding: "utf8", timeout: 1e4, windowsHide: true });
  if (listing.status !== 0) return [];
  return descendantsOf(parsePairs(listing.stdout), pid);
};
var wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
var warnSurvivor = async (print, sessionId, pid, listed) => {
  if (pid === void 0 || sessionId === void 0) return;
  let pids = [];
  let group = false;
  for (let waited = 0; ; waited += 50) {
    pids = platform.stillRunning(listed);
    group = platform.treeAlive(pid);
    if (!group && pids.length === 0) return;
    if (waited >= 1e3) break;
    await wait(50);
  }
  notice(
    print,
    sessionId,
    pids.length > 0 ? `A process the harness started was still running 1 s after the run ended (pid ${pids.join(", ")}).` : group ? `A process the harness started was still running 1 s after the run ended (process group ${pid}).` : void 0
  );
};
var flushStdout = async () => {
  await new Promise((resolve) => process.stdout.write("", resolve));
};

// relay/src/v1.mts
var MESSAGE_NAME = {
  user_message_chunk: "user_message",
  agent_message_chunk: "agent_message",
  agent_thought_chunk: "agent_thought"
};
var MODE_OPTION_ID = "mode";
var MODE_OPTION_NAME = "Session Mode";
var LEGACY_PLAN_ID = "plan-1";
var DIFF_META_KEY = "via/v1Diff";
var selectOptions = (options) => {
  const grouped = (all) => all.some((one) => "group" in one);
  if (!grouped(options)) return options;
  return options.map(({ group, ...rest }) => ({ ...rest, groupId: group }));
};
var configOption = (option) => {
  if (option.type === "boolean") {
    const { id: id2, ...rest2 } = option;
    return { ...rest2, configId: id2 };
  }
  const { id, options, ...rest } = option;
  return { ...rest, configId: id, options: selectOptions(options) };
};
var modeOption = (modes) => ({
  configId: MODE_OPTION_ID,
  name: MODE_OPTION_NAME,
  category: "mode",
  type: "select",
  currentValue: modes.currentModeId,
  options: modes.availableModes.map(({ id, ...rest }) => ({ value: id, ...rest }))
});
var isModeOption = (option) => option.category === "mode" && option.type === "select";
var withMode = (options, currentValue) => options.map((option) => isModeOption(option) && option.type === "select" ? { ...option, currentValue } : option);
var toolCallContent = (content) => {
  switch (content.type) {
    case "content":
    case "session":
      return [content];
    case "diff": {
      const { path: path3, oldText, newText, _meta } = content;
      const meta2 = { ..._meta, [DIFF_META_KEY]: { oldText: oldText ?? null, newText } };
      return [
        {
          type: "diff",
          changes: [oldText == null ? { operation: "add", path: path3, fileType: "text" } : { operation: "modify", path: path3, fileType: "text" }],
          _meta: meta2
        }
      ];
    }
    case "terminal":
      return [];
    default:
      return content;
  }
};
var received = (value) => value;
var idleState = (stopReason, usage) => {
  const extra = usage != null ? { usage } : {};
  switch (stopReason) {
    case "end_turn":
      return { state: "idle", stopReason, ...extra };
    case "max_tokens":
      return { state: "idle", stopReason, ...extra };
    case "max_turn_requests":
      return { state: "idle", stopReason, ...extra };
    case "refusal":
      return { state: "idle", stopReason, ...extra };
    case "cancelled":
      return { state: "idle", stopReason, ...extra };
    default:
      return received({ state: "idle", stopReason, ...extra });
  }
};
var ENDS = {
  user_message_chunk: ["agent_message_chunk", "agent_thought_chunk"],
  agent_message_chunk: ["user_message_chunk"],
  agent_thought_chunk: ["user_message_chunk"]
};
var noneOpen = () => ({
  user_message_chunk: null,
  agent_message_chunk: null,
  agent_thought_chunk: null
});
var closeMessages = (session) => {
  Object.assign(session.open, noneOpen());
};
var say = (n, update, report) => [
  { ...n, update, ...report != null && { _meta: { ...n._meta, ...report } } }
];
var messageId = (session, kind, supplied) => {
  for (const other of ENDS[kind]) session.open[other] = null;
  if (supplied != null) {
    session.open[kind] = null;
    return supplied;
  }
  const open2 = session.open[kind];
  if (open2 != null) return open2;
  session.counts[kind] += 1;
  const id = `${MESSAGE_NAME[kind]}-${session.counts[kind]}`;
  session.open[kind] = id;
  return id;
};
var toolCallUpdate = (u) => ({
  sessionUpdate: "tool_call_update",
  toolCallId: u.toolCallId,
  ...u.name != null && { name: u.name },
  ...u.title != null && { title: u.title },
  ...u.kind != null && { kind: u.kind },
  ...u.status != null && { status: u.status },
  ...u.content != null && { content: u.content.flatMap(toolCallContent) },
  ...u.locations != null && { locations: u.locations },
  ...u.rawInput != null && { rawInput: u.rawInput },
  ...u.rawOutput != null && { rawOutput: u.rawOutput }
});
var planUpdate = (n, u) => say(n, {
  sessionUpdate: "plan_update",
  plan: { type: "items", planId: LEGACY_PLAN_ID, entries: u.entries },
  ...u._meta != null && { _meta: u._meta }
});
var commandsUpdate = (n, u) => say(n, {
  ...u,
  availableCommands: u.availableCommands.map(({ input, ...command }) => ({
    type: "command",
    ...command,
    ...input != null && { input: { type: "text", ...input } }
  }))
});
var configUpdate = (notification, session, update) => {
  session.options = update.configOptions.map(configOption);
  return say(notification, { ...update, configOptions: session.options });
};
var modeUpdate = (notification, session, update) => {
  if (!session.options?.some(isModeOption)) return [];
  session.options = withMode(session.options, update.currentModeId);
  return say(notification, {
    sessionUpdate: "config_option_update",
    configOptions: session.options,
    ...update._meta != null && { _meta: update._meta }
  });
};
var subagentUpdate = (notification, update) => {
  const { state, ...rest } = update;
  const child = state != null ? received(state) : null;
  return [
    ...say(notification, { ...rest, ...child && { state: child } }),
    ...child ? [{ sessionId: update.sessionId, update: { sessionUpdate: "state_update", ...child } }] : []
  ];
};
var translate = (notification, session) => {
  const update = notification.update;
  switch (update.sessionUpdate) {
    case "user_message_chunk":
    case "agent_message_chunk":
    case "agent_thought_chunk":
      return say(notification, { ...update, messageId: messageId(session, update.sessionUpdate, update.messageId) });
    case "tool_call":
    case "tool_call_update":
      closeMessages(session);
      return say(notification, toolCallUpdate(update), update._meta);
    case "plan":
      return planUpdate(notification, update);
    case "available_commands_update":
      return commandsUpdate(notification, update);
    case "config_option_update":
      return configUpdate(notification, session, update);
    case "current_mode_update":
      return modeUpdate(notification, session, update);
    case "subagent_update":
      return subagentUpdate(notification, update);
    case "cursor_update":
    case "session_rewound":
      return say(notification, received(update));
    case "plan_update":
    case "plan_removed":
    case "session_info_update":
    case "usage_update":
    case "notice":
    case "compaction_update":
    case "compaction_summary_chunk":
    case "session_message":
    case "session_message_chunk":
    case "prompt_suggestions_update":
      return say(notification, update);
    default:
      return update;
  }
};
function translator() {
  const sessions = /* @__PURE__ */ new Map();
  const sessionOf = (sessionId) => {
    const known = sessions.get(sessionId);
    if (known) return known;
    const made = {
      options: null,
      open: noneOpen(),
      counts: { user_message_chunk: 0, agent_message_chunk: 0, agent_thought_chunk: 0 }
    };
    sessions.set(sessionId, made);
    return made;
  };
  return {
    sessionOpened(sessionId, opened) {
      const session = sessionOf(sessionId);
      const listed = (opened.configOptions ?? []).map(configOption);
      const withModes = opened.modes && !listed.some(isModeOption) ? [...listed, modeOption(opened.modes)] : listed;
      session.options = withModes.length > 0 ? withModes : null;
    },
    update(notification) {
      return translate(notification, sessionOf(notification.sessionId));
    },
    promptStarted(sessionId) {
      closeMessages(sessionOf(sessionId));
      return [{ sessionId, update: { sessionUpdate: "state_update", state: "running" } }];
    },
    promptFailed(sessionId, error2) {
      closeMessages(sessionOf(sessionId));
      return [{ sessionId, update: { sessionUpdate: "state_update", state: "idle", stopReason: "error", error: error2 } }];
    },
    promptEnded(sessionId, stopReason, usage) {
      closeMessages(sessionOf(sessionId));
      return [{ sessionId, update: { sessionUpdate: "state_update", ...idleState(stopReason, usage) } }];
    }
  };
}

// relay/src/client-v1.mts
var CAPABILITIES = {
  fs: { readTextFile: false, writeTextFile: false },
  terminal: false,
  session: { compaction: {}, notices: {} },
  subagents: {},
  elicitation: { form: {}, url: {} },
  _meta: { terminal_output_delta: true }
};
var announce = async (link, resume, session) => {
  const { ctx, shell, sessionId } = link;
  shell.out({ relay: "session", sessionId, cwd: shell.cwd });
  const title = env.RELAY_TITLE?.trim();
  const offered = session.init.agentCapabilities?.sessionCapabilities;
  if (!resume && title && offered?.title) await ctx.request(methods.agent.session.setTitle, { sessionId, title }).catch(() => {
  });
  const model = currentModel(session.configOptions.find((o) => o.id === "model"));
  if (model !== void 0) shell.out({ relay: "model", name: model });
};
var forgetV1 = (run, init) => {
  const { ctx, shell } = run;
  const sessionId = shell.forget;
  return forgetSession(
    shell,
    sessionId,
    init.agentCapabilities?.sessionCapabilities,
    (how) => ctx.request(how === "archived" ? methods.agent.session.archive : methods.agent.session.delete, { sessionId })
  );
};
var settle2 = async (chat) => {
  const outcome = chat.closing.run();
  const winner = await Promise.race([outcome, setTimeout2(2e3).then(() => "timeout")]);
  chat.closing.run = () => winner === "timeout" ? Promise.resolve("timeout") : outcome;
  return chat.last;
};
var drive = async (run) => {
  const { ctx, shell } = run;
  const { cwd: cwd2 } = shell;
  const init = await ctx.request(methods.agent.initialize, { protocolVersion: PROTOCOL_VERSION, clientCapabilities: CAPABILITIES });
  if (shell.forget) {
    await forgetV1(run, init);
    return void 0;
  }
  if (shell.quota) return shell.fail(NO_QUOTA);
  const resume = env.RELAY_SESSION;
  const opened = await openSession(
    shell,
    resume,
    (sessionId2) => ctx.request(methods.agent.session.load, { sessionId: sessionId2, cwd: cwd2, mcpServers: [] }),
    () => ctx.request(methods.agent.session.new, { cwd: cwd2, mcpServers: [] })
  );
  const sessionId = resume ?? opened.sessionId;
  noteBanner(run.banners, sessionId, opened);
  run.toV2.sessionOpened(sessionId, opened);
  shell.onCancel(async () => {
    await ctx.notify(methods.agent.session.cancel, { sessionId });
    await setTimeout2(500);
  });
  const caps = init.agentCapabilities?.sessionCapabilities;
  const closing = {
    run: () => closeOutcome(caps?.close ? () => ctx.request(methods.agent.session.close, { sessionId }) : void 0)
  };
  shell.onClose(() => closing.run(), sessionId);
  const link = { ctx, shell, sessionId };
  const tuning = readTuning(shell);
  const configOptions = await configure(link, tuning, { opened, first: true });
  await announce(link, resume, { init, configOptions });
  const chat = {
    run,
    link,
    tuning,
    images: init.agentCapabilities?.promptCapabilities?.image === true,
    reopens: caps?.close != null && caps?.resume != null,
    queue: [shell.prompt],
    steering: /* @__PURE__ */ new Set(),
    closing,
    interrupt: void 0,
    last: void 0,
    extensionSteers: Promise.resolve()
  };
  listenForInbox(chat);
  await converse(chat);
  return settle2(chat);
};
var connectV1 = async (shell) => {
  const base = { shell, toV2: translator(), turn: { busy: false, sentPrompt: false, spokeIdle: false }, banners: /* @__PURE__ */ new Map() };
  const last = await client({ name: "via" }).onRequest(
    methods.client.session.requestPermission,
    (ctx) => shell.ask({ ...ctx.params.toolCall, sessionId: ctx.params.sessionId }, ctx.params.options)
  ).onRequest(
    methods.client.elicitation.create,
    (ctx) => shell.elicit(ctx.params, ctx.signal)
  ).onNotification(methods.client.session.update, (ctx) => onUpdate(base, ctx.params)).connectWith(ndJsonStream2(shell.output, shell.input), (ctx) => drive({ ...base, ctx }));
  return { stopReason: last?.stopReason ?? null };
};

// relay/src/client-v2.mts
import { readFileSync } from "node:fs";

// node_modules/.pnpm/@agentclientprotocol+sdk@2.15.0_zod@4.6.7/node_modules/@agentclientprotocol/sdk/dist/v2/unstable/schema/index.js
var AGENT_METHODS2 = {
  initialize: "initialize",
  auth_login: "auth/login",
  providers_list: "providers/list",
  providers_set: "providers/set",
  providers_disable: "providers/disable",
  session_new: "session/new",
  session_set_config_option: "session/set_config_option",
  session_prompt: "session/prompt",
  session_cancel: "session/cancel",
  mcp_message: "mcp/message",
  session_list: "session/list",
  session_delete: "session/delete",
  session_fork: "session/fork",
  session_rewind: "session/rewind",
  session_archive: "session/archive",
  session_unarchive: "session/unarchive",
  session_status: "session/status",
  session_options: "session/options",
  session_set_title: "session/set_title",
  session_resume: "session/resume",
  session_close: "session/close",
  tool_call_cancel: "tool_call/cancel",
  terminal_cancel: "terminal/cancel",
  auth_logout: "auth/logout",
  auth_status: "auth/status",
  quota_status: "quota/status"
};
var CLIENT_METHODS2 = {
  session_request_permission: "session/request_permission",
  session_update: "session/update",
  mcp_message: "mcp/message",
  elicitation_create: "elicitation/create",
  elicitation_complete: "elicitation/complete",
  auth_status_update: "auth/status_update",
  quota_status_update: "quota/status_update"
};
var PROTOCOL_METHODS2 = {
  cancel_request: "$/cancel_request"
};
var PROTOCOL_VERSION2 = 2;

// node_modules/.pnpm/@agentclientprotocol+sdk@2.15.0_zod@4.6.7/node_modules/@agentclientprotocol/sdk/dist/v2/unstable/schema/zod.gen.js
var zRequestId2 = union([wideInt(), string2()]);
var zSessionId2 = string2();
var zToolCallId2 = string2();
var zToolKind2 = union([
  literal("read"),
  literal("edit"),
  literal("delete"),
  literal("move"),
  literal("search"),
  literal("execute"),
  literal("think"),
  literal("fetch"),
  literal("switch_mode"),
  literal("other"),
  string2()
]);
var zToolCallStatus2 = union([
  literal("pending"),
  literal("in_progress"),
  literal("paused"),
  literal("completed"),
  literal("failed"),
  literal("cancelled"),
  string2()
]);
var zRole2 = union([
  literal("assistant"),
  literal("user"),
  string2()
]);
var zAnnotations2 = object({
  audience: defaultOnError(vecSkipError(zRole2).nullish(), () => void 0),
  lastModified: defaultOnError(string2().nullish(), () => void 0),
  priority: defaultOnError(number2().gte(0).lte(1).nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zTextContent2 = object({
  text: string2(),
  annotations: defaultOnError(zAnnotations2.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zMediaType = string2();
var zImageContent2 = object({
  data: string2(),
  mimeType: zMediaType,
  uri: defaultOnError(url().nullish(), () => void 0),
  annotations: defaultOnError(zAnnotations2.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAudioContent2 = object({
  data: string2(),
  mimeType: zMediaType,
  annotations: defaultOnError(zAnnotations2.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zIconTheme = union([
  literal("light"),
  literal("dark"),
  string2()
]);
var zIcon = object({
  src: url(),
  mimeType: defaultOnError(zMediaType.nullish(), () => void 0),
  sizes: defaultOnError(vecSkipError(string2()).nullish(), () => void 0),
  theme: defaultOnError(zIconTheme.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zResourceLink2 = object({
  name: string2(),
  uri: url(),
  title: defaultOnError(string2().nullish(), () => void 0),
  description: defaultOnError(string2().nullish(), () => void 0),
  icons: defaultOnError(vecSkipError(zIcon).nullish(), () => void 0),
  mimeType: defaultOnError(zMediaType.nullish(), () => void 0),
  size: defaultOnError(wideInt().gte(0).nullish(), () => void 0),
  annotations: defaultOnError(zAnnotations2.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zTextResourceContents2 = object({
  text: string2(),
  uri: url(),
  mimeType: defaultOnError(zMediaType.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zBlobResourceContents2 = object({
  blob: string2(),
  uri: url(),
  mimeType: defaultOnError(zMediaType.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zEmbeddedResourceResource2 = union([
  zTextResourceContents2,
  zBlobResourceContents2
]);
var zEmbeddedResource2 = object({
  resource: zEmbeddedResourceResource2,
  annotations: defaultOnError(zAnnotations2.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSkillReference = object({
  name: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zContentBlock2 = preserveCustomPayload(union([
  zTextContent2.and(object({
    type: literal("text")
  })),
  zImageContent2.and(object({
    type: literal("image")
  })),
  zAudioContent2.and(object({
    type: literal("audio")
  })),
  zResourceLink2.and(object({
    type: literal("resource_link")
  })),
  zEmbeddedResource2.and(object({
    type: literal("resource")
  })),
  zSkillReference.and(object({
    type: literal("skill")
  })),
  excludeKnownTags(object({
    type: string2()
  }), "type", ["audio", "image", "resource", "resource_link", "skill", "text"])
]), "type", ["audio", "image", "resource", "resource_link", "skill", "text"]);
var zContent2 = object({
  content: zContentBlock2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zDiffFileType = union([
  literal("text"),
  literal("binary"),
  literal("directory"),
  literal("symlink"),
  string2()
]);
var zAbsolutePath = string2();
var zDiffPathChange = object({
  path: zAbsolutePath
});
var zDiffPathPairChange = object({
  oldPath: zAbsolutePath,
  path: zAbsolutePath
});
var zDiffChange = preserveCustomPayload(intersection(union([
  zDiffPathChange.and(object({
    operation: literal("add")
  })),
  zDiffPathChange.and(object({
    operation: literal("delete")
  })),
  zDiffPathChange.and(object({
    operation: literal("modify")
  })),
  zDiffPathPairChange.and(object({
    operation: literal("move")
  })),
  zDiffPathPairChange.and(object({
    operation: literal("copy")
  })),
  excludeKnownTags(object({
    operation: string2()
  }), "operation", ["add", "copy", "delete", "modify", "move"])
]), object({
  fileType: defaultOnError(zDiffFileType.nullish(), () => void 0),
  mimeType: defaultOnError(zMediaType.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
})), "operation", ["add", "copy", "delete", "modify", "move"]);
var zDiffPatchFormat = union([literal("git_patch"), string2()]);
var zDiffPatch = object({
  format: zDiffPatchFormat,
  text: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zDiff2 = object({
  changes: vecSkipError(zDiffChange),
  patch: defaultOnError(zDiffPatch.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zTerminalId2 = string2();
var zTerminal2 = object({
  terminalId: zTerminalId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionReference2 = object({
  sessionId: zSessionId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zToolCallContent2 = preserveCustomPayload(union([
  zContent2.and(object({
    type: literal("content")
  })),
  zDiff2.and(object({
    type: literal("diff")
  })),
  zTerminal2.and(object({
    type: literal("terminal")
  })),
  zSessionReference2.and(object({
    type: literal("session")
  })),
  excludeKnownTags(object({
    type: string2()
  }), "type", ["content", "diff", "session", "terminal"])
]), "type", ["content", "diff", "session", "terminal"]);
var zToolCallLocation2 = object({
  path: zAbsolutePath,
  line: defaultOnError(int().gte(1).max(4294967295, {
    error: "Invalid value: Expected uint32 to be <= 4294967295"
  }).nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zToolCallCancelCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zToolCallCapabilities = object({
  cancel: defaultOnError(zToolCallCancelCapabilities.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zToolCallUpdate2 = object({
  toolCallId: zToolCallId2,
  name: defaultOnError(string2().nullish(), () => void 0),
  title: defaultOnError(string2().nullish(), () => void 0),
  kind: defaultOnError(zToolKind2.nullish(), () => void 0),
  status: defaultOnError(zToolCallStatus2.nullish(), () => void 0),
  content: defaultOnError(vecSkipError(zToolCallContent2).nullish(), () => void 0),
  locations: defaultOnError(vecSkipError(zToolCallLocation2).nullish(), () => void 0),
  rawInput: defaultOnError(unknown().optional(), () => void 0),
  rawOutput: defaultOnError(unknown().optional(), () => void 0),
  capabilities: defaultOnError(zToolCallCapabilities.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zToolCallPermissionSubject = object({
  toolCall: zToolCallUpdate2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCommandPermissionSubject = object({
  command: string2(),
  cwd: zAbsolutePath,
  toolCallId: defaultOnError(zToolCallId2.nullish(), () => void 0),
  terminalId: defaultOnError(zTerminalId2.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zRequestPermissionSubject = preserveCustomPayload(union([
  zToolCallPermissionSubject.and(object({
    type: literal("tool_call")
  })),
  zCommandPermissionSubject.and(object({
    type: literal("command")
  })),
  excludeKnownTags(object({
    type: string2()
  }), "type", ["command", "tool_call"])
]), "type", ["command", "tool_call"]);
var zPermissionOptionId2 = string2();
var zPermissionOptionKind2 = union([
  literal("allow_once"),
  literal("allow_always"),
  literal("reject_once"),
  literal("reject_always"),
  string2()
]);
var zPermissionOption2 = object({
  optionId: zPermissionOptionId2,
  name: string2(),
  kind: zPermissionOptionKind2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zRequestPermissionRequest2 = object({
  sessionId: zSessionId2,
  title: string2(),
  description: defaultOnError(string2().nullish(), () => void 0),
  subject: zRequestPermissionSubject.nullish(),
  options: array(zPermissionOption2).min(1),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zElicitationSessionScope2 = forbidKeys(object({
  sessionId: zSessionId2,
  toolCallId: defaultOnError(zToolCallId2.nullish(), () => void 0)
}), ["requestId"]);
var zElicitationRequestScope2 = forbidKeys(object({
  requestId: zRequestId2
}), ["sessionId", "toolCallId"]);
var zElicitationSchemaType2 = literal("object");
var zStringFormat2 = union([
  literal("email"),
  literal("uri"),
  literal("date"),
  literal("date-time"),
  string2()
]);
var zEnumOption2 = object({
  const: string2(),
  title: string2(),
  description: defaultOnError(string2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zStringPropertySchema2 = object({
  title: defaultOnError(string2().nullish(), () => void 0),
  description: defaultOnError(string2().nullish(), () => void 0),
  minLength: int().gte(0).max(4294967295, {
    error: "Invalid value: Expected uint32 to be <= 4294967295"
  }).nullish(),
  maxLength: int().gte(0).max(4294967295, {
    error: "Invalid value: Expected uint32 to be <= 4294967295"
  }).nullish(),
  format: zStringFormat2.nullish(),
  default: defaultOnError(string2().nullish(), () => void 0),
  enum: array(string2()).min(1).nullish(),
  oneOf: array(zEnumOption2).min(1).nullish(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zNumberPropertySchema2 = object({
  title: defaultOnError(string2().nullish(), () => void 0),
  description: defaultOnError(string2().nullish(), () => void 0),
  minimum: number2().nullish(),
  maximum: number2().nullish(),
  default: defaultOnError(number2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zIntegerPropertySchema2 = object({
  title: defaultOnError(string2().nullish(), () => void 0),
  description: defaultOnError(string2().nullish(), () => void 0),
  minimum: wideInt().nullish(),
  maximum: wideInt().nullish(),
  default: defaultOnError(wideInt().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zBooleanPropertySchema2 = object({
  title: defaultOnError(string2().nullish(), () => void 0),
  description: defaultOnError(string2().nullish(), () => void 0),
  default: defaultOnError(boolean2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zStringMultiSelectItems2 = object({
  enum: array(string2()).min(1),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zTitledMultiSelectItems2 = forbidKeys(object({
  anyOf: array(zEnumOption2).min(1),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
}), ["type"]);
var zMultiSelectItems2 = preserveCustomPayload(union([
  zStringMultiSelectItems2.and(object({
    type: literal("string")
  })),
  excludeKnownTags(object({
    type: string2()
  }), "type", ["string"]),
  zTitledMultiSelectItems2
]), "type", ["string"]);
var zMultiSelectPropertySchema2 = object({
  title: defaultOnError(string2().nullish(), () => void 0),
  description: defaultOnError(string2().nullish(), () => void 0),
  minItems: wideInt().gte(0).nullish(),
  maxItems: wideInt().gte(0).nullish(),
  items: zMultiSelectItems2,
  default: defaultOnError(vecSkipError(string2()).nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zElicitationPropertySchema2 = preserveCustomPayload(union([
  zStringPropertySchema2.and(object({
    type: literal("string")
  })),
  zNumberPropertySchema2.and(object({
    type: literal("number")
  })),
  zIntegerPropertySchema2.and(object({
    type: literal("integer")
  })),
  zBooleanPropertySchema2.and(object({
    type: literal("boolean")
  })),
  zMultiSelectPropertySchema2.and(object({
    type: literal("array")
  })),
  excludeKnownTags(object({
    type: string2()
  }), "type", ["array", "boolean", "integer", "number", "string"])
]), "type", ["array", "boolean", "integer", "number", "string"]);
var zElicitationSchema2 = object({
  type: zElicitationSchemaType2,
  title: defaultOnError(string2().nullish(), () => void 0),
  properties: record(string2(), zElicitationPropertySchema2),
  required: array(string2()).nullish(),
  description: defaultOnError(string2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zElicitationFormMode2 = intersection(exactlyOneByRequiredKeys([zElicitationSessionScope2, zElicitationRequestScope2], [["sessionId"], ["requestId"]]), object({
  requestedSchema: zElicitationSchema2
}));
var zElicitationId2 = string2();
var zElicitationUrlMode2 = intersection(exactlyOneByRequiredKeys([zElicitationSessionScope2, zElicitationRequestScope2], [["sessionId"], ["requestId"]]), object({
  elicitationId: zElicitationId2,
  url: url()
}));
var zCreateElicitationRequest2 = preserveCustomPayload(intersection(union([
  zElicitationFormMode2.and(object({
    mode: literal("form")
  })),
  zElicitationUrlMode2.and(object({
    mode: literal("url")
  })),
  excludeKnownTags(intersection(exactlyOneByRequiredKeys([zElicitationSessionScope2, zElicitationRequestScope2], [["sessionId"], ["requestId"]]), object({
    mode: string2()
  })), "mode", ["form", "url"])
]), object({
  message: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
})), "mode", ["form", "url"]);
var zMcpServerAcpId2 = string2();
var zMcpRequestId2 = string2();
var zMessageMcpRequest2 = requireCompanionKey(object({
  serverId: zMcpServerAcpId2,
  requestId: zMcpRequestId2,
  method: string2(),
  params: record(string2(), unknown()).nullish(),
  sessionId: zSessionId2.nullish(),
  toolCallId: defaultOnError(zToolCallId2.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
}), "toolCallId", "sessionId");
var zExtRequest2 = unknown();
var zAgentRequest2 = object({
  id: zRequestId2,
  method: string2(),
  params: union([
    zRequestPermissionRequest2,
    zCreateElicitationRequest2,
    zMessageMcpRequest2,
    zExtRequest2
  ]).nullish()
});
var zProtocolVersion2 = int().gte(0).lte(65535);
var zImplementation2 = object({
  name: string2(),
  title: defaultOnError(string2().nullish(), () => void 0),
  version: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPromptImageCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPromptAudioCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPromptEmbeddedContextCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPromptSkillInlineCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPromptSkillCapabilities = object({
  inline: defaultOnError(zPromptSkillInlineCapabilities.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPromptCapabilities2 = object({
  image: defaultOnError(zPromptImageCapabilities.nullish(), () => void 0),
  audio: defaultOnError(zPromptAudioCapabilities.nullish(), () => void 0),
  embeddedContext: defaultOnError(zPromptEmbeddedContextCapabilities.nullish(), () => void 0),
  skill: defaultOnError(zPromptSkillCapabilities.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zMcpStdioCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zMcpHttpCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zMcpAcpCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zMcpCapabilities2 = object({
  stdio: defaultOnError(zMcpStdioCapabilities.nullish(), () => void 0),
  http: defaultOnError(zMcpHttpCapabilities.nullish(), () => void 0),
  acp: defaultOnError(zMcpAcpCapabilities.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionDeleteCapabilities2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionAdditionalDirectoriesCapabilities2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionSystemPromptOverrideCapabilities2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionSystemPromptModeCapabilities2 = object({
  override: defaultOnError(zSessionSystemPromptOverrideCapabilities2.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionSystemPromptCapabilities2 = object({
  mode: defaultOnError(zSessionSystemPromptModeCapabilities2.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionForkCapabilities2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionArchiveCapabilities2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionStatusCapabilities2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionOptionsCapabilities2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionTitleCapabilities2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionCapabilities2 = object({
  prompt: defaultOnError(zPromptCapabilities2.nullish(), () => void 0),
  mcp: defaultOnError(zMcpCapabilities2.nullish(), () => void 0),
  delete: defaultOnError(zSessionDeleteCapabilities2.nullish(), () => void 0),
  additionalDirectories: defaultOnError(zSessionAdditionalDirectoriesCapabilities2.nullish(), () => void 0),
  systemPrompt: defaultOnError(zSessionSystemPromptCapabilities2.nullish(), () => void 0),
  fork: defaultOnError(zSessionForkCapabilities2.nullish(), () => void 0),
  archive: defaultOnError(zSessionArchiveCapabilities2.nullish(), () => void 0),
  status: defaultOnError(zSessionStatusCapabilities2.nullish(), () => void 0),
  options: defaultOnError(zSessionOptionsCapabilities2.nullish(), () => void 0),
  title: defaultOnError(zSessionTitleCapabilities2.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAuthStatusCapabilities2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAgentAuthCapabilities2 = object({
  status: defaultOnError(zAuthStatusCapabilities2.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zProvidersCapabilities2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zQuotaCapabilities2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAgentCapabilities2 = object({
  session: defaultOnError(zSessionCapabilities2.nullish(), () => void 0),
  auth: defaultOnError(zAgentAuthCapabilities2.nullish(), () => void 0),
  providers: defaultOnError(zProvidersCapabilities2.nullish(), () => void 0),
  quota: defaultOnError(zQuotaCapabilities2.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAuthMethodId2 = string2();
var zEnvVariable2 = object({
  name: string2(),
  value: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAuthMethodTerminal2 = object({
  methodId: zAuthMethodId2,
  name: string2(),
  description: defaultOnError(string2().nullish(), () => void 0),
  args: defaultOnNull(array(string2()), () => []).optional(),
  env: defaultOnNull(array(zEnvVariable2), () => []).optional(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAuthMethodAgent2 = object({
  methodId: zAuthMethodId2,
  name: string2(),
  description: defaultOnError(string2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAuthMethod2 = preserveCustomPayload(union([
  zAuthMethodTerminal2.and(object({
    type: literal("terminal")
  })),
  zAuthMethodAgent2.and(object({
    type: literal("agent")
  })),
  excludeKnownTags(object({
    type: string2(),
    methodId: zAuthMethodId2,
    name: string2()
  }), "type", ["agent", "terminal"])
]), "type", ["agent", "terminal"]);
var zInitializeResponse2 = object({
  protocolVersion: zProtocolVersion2,
  info: zImplementation2,
  capabilities: defaultOnError(zAgentCapabilities2.optional().default({}), () => ({})),
  authMethods: defaultOnError(vecSkipError(zAuthMethod2).optional(), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zLoginAuthResponse = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zProviderId2 = string2();
var zLlmProtocol2 = union([
  literal("anthropic"),
  literal("openai"),
  literal("azure"),
  literal("vertex"),
  literal("bedrock"),
  string2()
]);
var zProviderCurrentConfig2 = object({
  apiType: zLlmProtocol2,
  baseUrl: url(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zProviderInfo2 = object({
  providerId: zProviderId2,
  supported: requiredDefaultOnError(vecSkipError(zLlmProtocol2), () => []),
  required: boolean2(),
  current: zProviderCurrentConfig2.nullish(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zListProvidersResponse2 = object({
  providers: array(zProviderInfo2),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSetProviderResponse2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zDisableProviderResponse2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zLogoutAuthResponse = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAuthState2 = union([
  literal("authenticated"),
  literal("unauthenticated"),
  literal("not_required"),
  literal("unknown"),
  string2()
]);
var zAuthAccount2 = object({
  label: string2(),
  description: defaultOnError(string2().nullish(), () => void 0),
  active: defaultOnError(boolean2().nullish(), () => void 0),
  name: defaultOnError(string2().nullish(), () => void 0),
  email: defaultOnError(string2().nullish(), () => void 0),
  organization: defaultOnError(string2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAuthStatusResponse2 = object({
  state: zAuthState2,
  accounts: defaultOnError(vecSkipError(zAuthAccount2).optional(), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zQuotaPoolId2 = string2();
var zQuotaPoolState2 = union([
  literal("available"),
  literal("exhausted"),
  literal("unavailable"),
  string2()
]);
var zQuotaMeterId2 = string2();
var zQuotaMeterStatus2 = union([
  literal("ok"),
  literal("warning"),
  literal("exceeded"),
  string2()
]);
var zQuotaMeter2 = object({
  meterId: zQuotaMeterId2,
  label: defaultOnError(string2().nullish(), () => void 0),
  usedPercent: defaultOnError(number2().nullish(), () => void 0),
  used: defaultOnError(number2().nullish(), () => void 0),
  limit: defaultOnError(number2().nullish(), () => void 0),
  remaining: defaultOnError(number2().nullish(), () => void 0),
  unit: defaultOnError(string2().nullish(), () => void 0),
  window: defaultOnError(string2().nullish(), () => void 0),
  resetsAt: defaultOnError(iso_exports.datetime({ offset: true }).nullish(), () => void 0),
  status: defaultOnError(zQuotaMeterStatus2.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zQuotaPool2 = object({
  poolId: zQuotaPoolId2,
  label: defaultOnError(string2().nullish(), () => void 0),
  description: defaultOnError(string2().nullish(), () => void 0),
  url: defaultOnError(url().nullish(), () => void 0),
  state: defaultOnError(zQuotaPoolState2.nullish(), () => void 0),
  meters: requiredDefaultOnError(vecSkipError(zQuotaMeter2), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zQuotaStatusResponse2 = object({
  pools: requiredDefaultOnError(vecSkipError(zQuotaPool2), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionConfigId2 = string2();
var zSessionConfigOptionCategory2 = union([
  literal("mode"),
  literal("model"),
  literal("model_config"),
  literal("speed"),
  literal("thought_level"),
  string2()
]);
var zSessionConfigValueId2 = string2();
var zSessionConfigSelectOption2 = object({
  value: zSessionConfigValueId2,
  name: string2(),
  description: defaultOnError(string2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionConfigGroupId2 = string2();
var zSessionConfigSelectGroup2 = object({
  groupId: zSessionConfigGroupId2,
  name: string2(),
  options: requiredDefaultOnError(vecSkipError(zSessionConfigSelectOption2), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionConfigSelectOptions2 = union([
  array(zSessionConfigSelectOption2).min(1),
  array(zSessionConfigSelectGroup2).min(1)
]);
var zSessionConfigSelect2 = object({
  currentValue: zSessionConfigValueId2,
  options: zSessionConfigSelectOptions2
});
var zSessionConfigBoolean2 = object({
  currentValue: boolean2()
});
var zSessionConfigOption2 = preserveCustomPayload(intersection(union([
  zSessionConfigSelect2.and(object({
    type: literal("select")
  })),
  zSessionConfigBoolean2.and(object({
    type: literal("boolean")
  })),
  excludeKnownTags(object({
    type: string2()
  }), "type", ["boolean", "select"])
]), object({
  configId: zSessionConfigId2,
  name: string2(),
  description: defaultOnError(string2().nullish(), () => void 0),
  category: defaultOnError(zSessionConfigOptionCategory2.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
})), "type", ["boolean", "select"]);
var zTextCommandInput = object({
  hint: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAvailableCommandInput2 = preserveCustomPayload(union([
  zTextCommandInput.and(object({
    type: literal("text")
  })),
  excludeKnownTags(object({
    type: string2()
  }), "type", ["text"])
]), "type", ["text"]);
var zCommand = object({
  name: string2(),
  description: string2(),
  input: defaultOnError(zAvailableCommandInput2.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSkill = object({
  name: string2(),
  description: string2(),
  path: defaultOnError(zAbsolutePath.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAvailableCommand2 = preserveCustomPayload(union([
  zCommand.and(object({
    type: literal("command")
  })),
  zSkill.and(object({
    type: literal("skill")
  })),
  excludeKnownTags(object({
    type: string2(),
    name: string2(),
    description: string2()
  }), "type", ["command", "skill"])
]), "type", ["command", "skill"]);
var zNewSessionResponse2 = object({
  sessionId: zSessionId2,
  configOptions: defaultOnError(vecSkipError(zSessionConfigOption2).optional(), () => []),
  availableCommands: defaultOnError(vecSkipError(zAvailableCommand2).optional(), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionInfo2 = object({
  sessionId: zSessionId2,
  cwd: zAbsolutePath,
  additionalDirectories: defaultOnNull(array(zAbsolutePath), () => []).optional(),
  title: defaultOnError(string2().nullish(), () => void 0),
  updatedAt: defaultOnError(iso_exports.datetime({ offset: true }).nullish(), () => void 0),
  archived: defaultOnError(boolean2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionListCursor = string2();
var zListSessionsResponse2 = object({
  sessions: requiredDefaultOnError(vecSkipError(zSessionInfo2), () => []),
  nextCursor: zSessionListCursor.nullish(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zDeleteSessionResponse2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zForkSessionResponse2 = object({
  sessionId: zSessionId2,
  configOptions: defaultOnError(vecSkipError(zSessionConfigOption2).optional(), () => []),
  availableCommands: defaultOnError(vecSkipError(zAvailableCommand2).optional(), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zRewindSessionResponse2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zArchiveSessionResponse2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zUnarchiveSessionResponse2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionStatus2 = union([
  literal("open"),
  literal("saved"),
  string2()
]);
var zBackgroundTerminal = object({
  terminalId: zTerminalId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zBackgroundToolCall = object({
  toolCallId: zToolCallId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zBackgroundSubagent = object({
  sessionId: zSessionId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zBackgroundWork = preserveCustomPayload(union([
  zBackgroundTerminal.and(object({
    type: literal("terminal")
  })),
  zBackgroundToolCall.and(object({
    type: literal("tool_call")
  })),
  zBackgroundSubagent.and(object({
    type: literal("subagent")
  })),
  excludeKnownTags(object({
    type: string2()
  }), "type", ["subagent", "terminal", "tool_call"])
]), "type", ["subagent", "terminal", "tool_call"]);
var zRunningStateUpdate2 = object({
  background: defaultOnError(array(zBackgroundWork).nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zErrorCode2 = union([
  literal(-32700),
  literal(-32600),
  literal(-32601),
  literal(-32602),
  literal(-32603),
  literal(-32800),
  literal(-32e3),
  literal(-32002),
  literal(-32022),
  literal(-32003),
  literal(-32004),
  int().min(-2147483648, {
    error: "Invalid value: Expected int32 to be >= -2147483648"
  }).max(2147483647, {
    error: "Invalid value: Expected int32 to be <= 2147483647"
  })
]);
var zUnsupportedProtocolVersionErrorData = object({
  requested: zProtocolVersion2,
  supported: array(zProtocolVersion2),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionNotFoundErrorData = object({
  sessionId: zSessionId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zQuotaExceededErrorData = object({
  poolId: defaultOnError(zQuotaPoolId2.nullish(), () => void 0),
  meterId: defaultOnError(zQuotaMeterId2.nullish(), () => void 0),
  resetsAt: defaultOnError(iso_exports.datetime({ offset: true }).nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zErrorData = unknown();
var zError2 = object({
  code: zErrorCode2,
  message: string2(),
  data: defaultOnError(zErrorData.nullish(), () => void 0)
});
var zErrorStopReason2 = object({
  error: defaultOnError(zError2.nullish(), () => void 0)
});
var zUsage2 = object({
  totalTokens: wideInt().gte(0),
  inputTokens: wideInt().gte(0),
  outputTokens: wideInt().gte(0),
  thoughtTokens: defaultOnError(wideInt().gte(0).nullish(), () => void 0),
  cachedReadTokens: defaultOnError(wideInt().gte(0).nullish(), () => void 0),
  cachedWriteTokens: defaultOnError(wideInt().gte(0).nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zIdleStateUpdate2 = defaultOnErrorOptionalStringTag(preserveCustomPayload(intersection(union([
  object({
    stopReason: literal("end_turn")
  }),
  object({
    stopReason: literal("max_tokens")
  }),
  object({
    stopReason: literal("max_turn_requests")
  }),
  object({
    stopReason: literal("refusal")
  }),
  object({
    stopReason: literal("cancelled")
  }),
  zErrorStopReason2.and(object({
    stopReason: literal("error")
  })),
  excludeKnownTags(object({
    stopReason: string2()
  }), "stopReason", [
    "cancelled",
    "end_turn",
    "error",
    "max_tokens",
    "max_turn_requests",
    "refusal"
  ]),
  object({
    stopReason: _null3().optional()
  })
]), object({
  usage: defaultOnError(zUsage2.nullish(), () => void 0),
  background: defaultOnError(array(zBackgroundWork).nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0),
  stopReason: defaultOnError(string2().nullish(), () => void 0)
})), "stopReason", [
  "cancelled",
  "end_turn",
  "error",
  "max_tokens",
  "max_turn_requests",
  "refusal"
]), "stopReason");
var zRequiresActionStateUpdate2 = object({
  background: defaultOnError(array(zBackgroundWork).nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zUnknownStateUpdate2 = object({
  background: defaultOnError(array(zBackgroundWork).nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zStateUpdate2 = preserveCustomPayload(union([
  zRunningStateUpdate2.and(object({
    state: literal("running")
  })),
  zIdleStateUpdate2.and(object({
    state: literal("idle")
  })),
  zRequiresActionStateUpdate2.and(object({
    state: literal("requires_action")
  })),
  zUnknownStateUpdate2.and(object({
    state: literal("unknown")
  })),
  excludeKnownTags(object({
    state: string2()
  }), "state", ["idle", "requires_action", "running", "unknown"])
]), "state", ["idle", "requires_action", "running", "unknown"]);
var zSessionStatusResponse2 = object({
  status: zSessionStatus2,
  state: defaultOnError(zStateUpdate2.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionOptionsResponse2 = object({
  configOptions: defaultOnError(vecSkipError(zSessionConfigOption2).optional(), () => []),
  availableCommands: defaultOnError(vecSkipError(zAvailableCommand2).optional(), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSetSessionTitleResponse2 = object({
  title: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zResumeSessionResponse2 = object({
  configOptions: defaultOnError(vecSkipError(zSessionConfigOption2).optional(), () => []),
  availableCommands: defaultOnError(vecSkipError(zAvailableCommand2).optional(), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCloseSessionResponse2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCancelToolCallResponse = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCancelTerminalResponse = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSetSessionConfigOptionResponse2 = object({
  configOptions: vecSkipError(zSessionConfigOption2),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zMessageId2 = string2();
var zPromptResponse2 = object({
  messageId: zMessageId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zExtResponse2 = unknown();
var zAgentResponse2 = union([
  object({
    id: zRequestId2,
    result: union([
      zInitializeResponse2,
      zLoginAuthResponse,
      zListProvidersResponse2,
      zSetProviderResponse2,
      zDisableProviderResponse2,
      zLogoutAuthResponse,
      zAuthStatusResponse2,
      zQuotaStatusResponse2,
      zNewSessionResponse2,
      zListSessionsResponse2,
      zDeleteSessionResponse2,
      zForkSessionResponse2,
      zRewindSessionResponse2,
      zArchiveSessionResponse2,
      zUnarchiveSessionResponse2,
      zSessionStatusResponse2,
      zSessionOptionsResponse2,
      zSetSessionTitleResponse2,
      zResumeSessionResponse2,
      zCloseSessionResponse2,
      zCancelToolCallResponse,
      zCancelTerminalResponse,
      zSetSessionConfigOptionResponse2,
      zPromptResponse2,
      zExtResponse2
    ])
  }),
  object({
    id: union([wideInt(), string2()]).nullable(),
    error: zError2
  })
]);
var zContentChunk2 = object({
  messageId: zMessageId2,
  content: zContentBlock2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zUserMessage = object({
  messageId: zMessageId2,
  content: defaultOnError(vecSkipError(zContentBlock2).nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAgentMessage = object({
  messageId: zMessageId2,
  content: defaultOnError(vecSkipError(zContentBlock2).nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAgentThought = object({
  messageId: zMessageId2,
  content: defaultOnError(vecSkipError(zContentBlock2).nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zToolCallContentChunk = object({
  toolCallId: zToolCallId2,
  content: zToolCallContent2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zTerminalOutput = object({
  data: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zTerminalExitStatus2 = object({
  exitCode: defaultOnError(wideInt().nullish(), () => void 0),
  signal: defaultOnError(string2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zTerminalSize = object({
  cols: int().gte(1).lte(65535),
  rows: int().gte(1).lte(65535),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zTerminalCancelCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zTerminalCapabilities = object({
  cancel: defaultOnError(zTerminalCancelCapabilities.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zTerminalUpdate = object({
  terminalId: zTerminalId2,
  command: defaultOnError(string2().nullish(), () => void 0),
  cwd: defaultOnError(zAbsolutePath.nullish(), () => void 0),
  output: defaultOnError(zTerminalOutput.nullish(), () => void 0),
  exitStatus: defaultOnError(zTerminalExitStatus2.nullish(), () => void 0),
  size: defaultOnError(zTerminalSize.nullish(), () => void 0),
  capabilities: defaultOnError(zTerminalCapabilities.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zTerminalOutputChunk = object({
  terminalId: zTerminalId2,
  data: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPlanId2 = string2();
var zPlanEntryPriority2 = union([
  literal("high"),
  literal("medium"),
  literal("low"),
  string2()
]);
var zPlanEntryStatus2 = union([
  literal("pending"),
  literal("in_progress"),
  literal("completed"),
  literal("cancelled"),
  string2()
]);
var zPlanEntry2 = object({
  content: string2(),
  priority: zPlanEntryPriority2,
  status: zPlanEntryStatus2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPlanItems2 = object({
  planId: zPlanId2,
  entries: vecSkipError(zPlanEntry2),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPlanMarkdown2 = object({
  planId: zPlanId2,
  content: string2(),
  path: defaultOnError(zAbsolutePath.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPlanUpdateContent2 = preserveCustomPayload(union([
  zPlanItems2.and(object({
    type: literal("items")
  })),
  zPlanMarkdown2.and(object({
    type: literal("markdown")
  })),
  excludeKnownTags(object({
    type: string2(),
    planId: zPlanId2
  }), "type", ["items", "markdown"])
]), "type", ["items", "markdown"]);
var zPlanUpdate2 = object({
  plan: zPlanUpdateContent2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPlanRemoved2 = object({
  planId: zPlanId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAvailableCommandsUpdate2 = object({
  availableCommands: vecSkipError(zAvailableCommand2),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zConfigOptionUpdate2 = object({
  configOptions: vecSkipError(zSessionConfigOption2),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionInfoUpdate2 = object({
  title: defaultOnError(string2().nullish(), () => void 0),
  updatedAt: defaultOnError(iso_exports.datetime({ offset: true }).nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCost2 = object({
  amount: number2(),
  currency: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zUsageUpdate2 = object({
  used: wideInt().gte(0).nullish(),
  size: wideInt().gte(0).nullish(),
  cost: defaultOnError(zCost2.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zNoticeSeverity2 = union([
  literal("info"),
  literal("warning"),
  literal("error"),
  string2()
]);
var zNotice2 = object({
  severity: zNoticeSeverity2,
  title: string2().min(1),
  description: defaultOnError(string2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCompactionId2 = string2();
var zCompactionStatus2 = union([
  literal("in_progress"),
  literal("completed"),
  literal("failed"),
  literal("cancelled"),
  string2()
]);
var zCompactionUpdate2 = object({
  compactionId: zCompactionId2,
  status: defaultOnError(zCompactionStatus2.nullish(), () => void 0),
  summary: defaultOnError(vecSkipError(zContentBlock2).nullish(), () => void 0),
  error: defaultOnError(string2().nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCompactionSummaryChunk2 = object({
  compactionId: zCompactionId2,
  content: zContentBlock2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zReplayComplete = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPromptSuggestion2 = object({
  prompt: array(zContentBlock2).min(1),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPromptSuggestionsUpdate2 = object({
  suggestions: vecSkipError(zPromptSuggestion2),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCursorId2 = string2();
var zCursorForkCapabilities2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCursorRewindCapabilities2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCursorCapabilities2 = object({
  fork: defaultOnError(zCursorForkCapabilities2.nullish(), () => void 0),
  rewind: defaultOnError(zCursorRewindCapabilities2.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCursorAnchorPosition2 = union([
  literal("before"),
  literal("after"),
  string2()
]);
var zCursorMessageAnchor2 = object({
  messageId: zMessageId2,
  position: zCursorAnchorPosition2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCursorToolCallAnchor2 = object({
  toolCallId: zToolCallId2,
  position: zCursorAnchorPosition2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCursorCompactionAnchor2 = object({
  compactionId: zCompactionId2,
  position: zCursorAnchorPosition2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCursorAnchor2 = preserveCustomPayload(union([
  zCursorMessageAnchor2.and(object({
    type: literal("user_message")
  })),
  zCursorMessageAnchor2.and(object({
    type: literal("agent_message")
  })),
  zCursorMessageAnchor2.and(object({
    type: literal("agent_thought")
  })),
  zCursorMessageAnchor2.and(object({
    type: literal("session_message")
  })),
  zCursorToolCallAnchor2.and(object({
    type: literal("tool_call")
  })),
  zCursorCompactionAnchor2.and(object({
    type: literal("compaction")
  })),
  excludeKnownTags(object({
    type: string2()
  }), "type", [
    "agent_message",
    "agent_thought",
    "compaction",
    "session_message",
    "tool_call",
    "user_message"
  ])
]), "type", [
  "agent_message",
  "agent_thought",
  "compaction",
  "session_message",
  "tool_call",
  "user_message"
]);
var zCursorUpdate2 = object({
  cursorId: zCursorId2,
  capabilities: defaultOnError(zCursorCapabilities2.nullish(), () => void 0),
  anchor: zCursorAnchor2.nullish(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionRewound2 = object({
  cursorId: zCursorId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionCancelCapabilities2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSubagentSessionCapabilities2 = object({
  cancel: defaultOnError(zSessionCancelCapabilities2.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSubagentUpdate2 = object({
  sessionId: zSessionId2,
  title: defaultOnError(string2().nullish(), () => void 0),
  description: defaultOnError(string2().nullish(), () => void 0),
  capabilities: defaultOnError(zSubagentSessionCapabilities2.nullish(), () => void 0),
  state: defaultOnError(zStateUpdate2.nullish(), () => void 0),
  cwd: zAbsolutePath.nullish(),
  additionalDirectories: array(zAbsolutePath).nullish(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionMessage2 = object({
  messageId: zMessageId2,
  senderSessionId: defaultOnError(zSessionId2.nullish(), () => void 0),
  recipientSessionId: defaultOnError(zSessionId2.nullish(), () => void 0),
  senderMessageId: defaultOnError(zMessageId2.nullish(), () => void 0),
  recipientMessageId: defaultOnError(zMessageId2.nullish(), () => void 0),
  content: defaultOnError(vecSkipError(zContentBlock2).nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionMessageChunk2 = object({
  messageId: zMessageId2,
  content: zContentBlock2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionUpdate2 = preserveCustomPayload(union([
  zContentChunk2.and(object({
    sessionUpdate: literal("user_message_chunk")
  })),
  zUserMessage.and(object({
    sessionUpdate: literal("user_message")
  })),
  zContentChunk2.and(object({
    sessionUpdate: literal("agent_message_chunk")
  })),
  zAgentMessage.and(object({
    sessionUpdate: literal("agent_message")
  })),
  zContentChunk2.and(object({
    sessionUpdate: literal("agent_thought_chunk")
  })),
  zAgentThought.and(object({
    sessionUpdate: literal("agent_thought")
  })),
  zStateUpdate2.and(object({
    sessionUpdate: literal("state_update")
  })),
  zToolCallContentChunk.and(object({
    sessionUpdate: literal("tool_call_content_chunk")
  })),
  zToolCallUpdate2.and(object({
    sessionUpdate: literal("tool_call_update")
  })),
  zTerminalUpdate.and(object({
    sessionUpdate: literal("terminal_update")
  })),
  zTerminalOutputChunk.and(object({
    sessionUpdate: literal("terminal_output_chunk")
  })),
  zPlanUpdate2.and(object({
    sessionUpdate: literal("plan_update")
  })),
  zPlanRemoved2.and(object({
    sessionUpdate: literal("plan_removed")
  })),
  zAvailableCommandsUpdate2.and(object({
    sessionUpdate: literal("available_commands_update")
  })),
  zConfigOptionUpdate2.and(object({
    sessionUpdate: literal("config_option_update")
  })),
  zSessionInfoUpdate2.and(object({
    sessionUpdate: literal("session_info_update")
  })),
  zUsageUpdate2.and(object({
    sessionUpdate: literal("usage_update")
  })),
  zNotice2.and(object({
    sessionUpdate: literal("notice")
  })),
  zCompactionUpdate2.and(object({
    sessionUpdate: literal("compaction_update")
  })),
  zCompactionSummaryChunk2.and(object({
    sessionUpdate: literal("compaction_summary_chunk")
  })),
  zReplayComplete.and(object({
    sessionUpdate: literal("replay_complete")
  })),
  zPromptSuggestionsUpdate2.and(object({
    sessionUpdate: literal("prompt_suggestions_update")
  })),
  zCursorUpdate2.and(object({
    sessionUpdate: literal("cursor_update")
  })),
  zSessionRewound2.and(object({
    sessionUpdate: literal("session_rewound")
  })),
  zSubagentUpdate2.and(object({
    sessionUpdate: literal("subagent_update")
  })),
  zSessionMessage2.and(object({
    sessionUpdate: literal("session_message")
  })),
  zSessionMessageChunk2.and(object({
    sessionUpdate: literal("session_message_chunk")
  })),
  excludeKnownTags(object({
    sessionUpdate: string2()
  }), "sessionUpdate", [
    "agent_message",
    "agent_message_chunk",
    "agent_thought",
    "agent_thought_chunk",
    "available_commands_update",
    "compaction_summary_chunk",
    "compaction_update",
    "config_option_update",
    "cursor_update",
    "notice",
    "plan_removed",
    "plan_update",
    "prompt_suggestions_update",
    "replay_complete",
    "session_info_update",
    "session_message",
    "session_message_chunk",
    "session_rewound",
    "state_update",
    "subagent_update",
    "terminal_output_chunk",
    "terminal_update",
    "tool_call_content_chunk",
    "tool_call_update",
    "usage_update",
    "user_message",
    "user_message_chunk"
  ])
]), "sessionUpdate", [
  "agent_message",
  "agent_message_chunk",
  "agent_thought",
  "agent_thought_chunk",
  "available_commands_update",
  "compaction_summary_chunk",
  "compaction_update",
  "config_option_update",
  "cursor_update",
  "notice",
  "plan_removed",
  "plan_update",
  "prompt_suggestions_update",
  "replay_complete",
  "session_info_update",
  "session_message",
  "session_message_chunk",
  "session_rewound",
  "state_update",
  "subagent_update",
  "terminal_output_chunk",
  "terminal_update",
  "tool_call_content_chunk",
  "tool_call_update",
  "usage_update",
  "user_message",
  "user_message_chunk"
]);
var zUpdateSessionNotification = object({
  sessionId: zSessionId2,
  update: zSessionUpdate2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCompleteElicitationNotification2 = object({
  elicitationId: zElicitationId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAuthStatusUpdateNotification2 = object({
  state: zAuthState2,
  accounts: defaultOnError(vecSkipError(zAuthAccount2).optional(), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zQuotaStatusUpdateNotification2 = object({
  pools: requiredDefaultOnError(vecSkipError(zQuotaPool2), () => []),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zExtNotification2 = unknown();
var zAgentNotification2 = object({
  method: string2(),
  params: union([
    zUpdateSessionNotification,
    zCompleteElicitationNotification2,
    zAuthStatusUpdateNotification2,
    zQuotaStatusUpdateNotification2,
    zExtNotification2
  ]).nullish()
});
var zTerminalAuthCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zClientAuthCapabilities = object({
  terminal: defaultOnError(zTerminalAuthCapabilities.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zElicitationFormCapabilities2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zElicitationUrlCapabilities2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zElicitationCapabilities2 = object({
  form: defaultOnError(zElicitationFormCapabilities2.nullish(), () => void 0),
  url: defaultOnError(zElicitationUrlCapabilities2.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPromptSuggestionsImageCapabilities2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPromptSuggestionsAudioCapabilities2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPromptSuggestionsEmbeddedContextCapabilities2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zPromptSuggestionsCapabilities2 = object({
  image: defaultOnError(zPromptSuggestionsImageCapabilities2.nullish(), () => void 0),
  audio: defaultOnError(zPromptSuggestionsAudioCapabilities2.nullish(), () => void 0),
  embeddedContext: defaultOnError(zPromptSuggestionsEmbeddedContextCapabilities2.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCommandsSkillCapabilities = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCommandsCapabilities = object({
  skill: defaultOnError(zCommandsSkillCapabilities.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionRewindCapabilities2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zClientSessionCapabilities2 = object({
  promptSuggestions: defaultOnError(zPromptSuggestionsCapabilities2.nullish(), () => void 0),
  commands: defaultOnError(zCommandsCapabilities.nullish(), () => void 0),
  rewind: defaultOnError(zSessionRewindCapabilities2.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zClientCapabilities2 = object({
  auth: defaultOnError(zClientAuthCapabilities.nullish(), () => void 0),
  elicitation: defaultOnError(zElicitationCapabilities2.nullish(), () => void 0),
  session: defaultOnError(zClientSessionCapabilities2.nullish(), () => void 0),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zInitializeRequest2 = object({
  protocolVersion: zProtocolVersion2,
  info: zImplementation2,
  capabilities: defaultOnError(zClientCapabilities2.optional().default({}), () => ({})),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zLoginAuthRequest = object({
  methodId: zAuthMethodId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zListProvidersRequest2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSetProviderRequest2 = object({
  providerId: zProviderId2,
  apiType: zLlmProtocol2,
  baseUrl: url(),
  headers: record(string2(), string2()).optional(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zDisableProviderRequest2 = object({
  providerId: zProviderId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zLogoutAuthRequest = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zAuthStatusRequest2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zQuotaStatusRequest2 = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zHttpHeader2 = object({
  name: string2(),
  value: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zMcpServerHttp2 = object({
  name: string2(),
  url: url(),
  headers: defaultOnNull(array(zHttpHeader2), () => []).optional(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zMcpServerAcp2 = object({
  name: string2(),
  serverId: zMcpServerAcpId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zMcpServerStdio2 = object({
  name: string2(),
  command: zAbsolutePath,
  args: defaultOnNull(array(string2()), () => []).optional(),
  env: defaultOnNull(array(zEnvVariable2), () => []).optional(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zMcpServer2 = preserveCustomPayload(union([
  zMcpServerHttp2.and(object({
    type: literal("http")
  })),
  zMcpServerAcp2.and(object({
    type: literal("acp")
  })),
  zMcpServerStdio2.and(object({
    type: literal("stdio")
  })),
  excludeKnownTags(object({
    type: string2()
  }), "type", ["acp", "http", "stdio"])
]), "type", ["acp", "http", "stdio"]);
var zSystemPromptMode2 = union([
  literal("append"),
  literal("override"),
  string2()
]);
var zSystemPrompt2 = object({
  mode: zSystemPromptMode2,
  content: array(zContentBlock2).min(1),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zInitialSessionConfigOption2 = preserveCustomPayload(intersection(union([
  object({
    type: literal("id"),
    value: zSessionConfigValueId2
  }),
  object({
    type: literal("boolean"),
    value: boolean2()
  }),
  excludeKnownTags(object({
    type: string2(),
    value: unknown()
  }), "type", ["boolean", "id"])
]), object({
  configId: zSessionConfigId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
})), "type", ["boolean", "id"]);
var zNewSessionRequest2 = object({
  cwd: zAbsolutePath,
  additionalDirectories: defaultOnNull(array(zAbsolutePath), () => []).optional(),
  mcpServers: defaultOnNull(array(zMcpServer2), () => []).optional(),
  systemPrompt: zSystemPrompt2.nullish(),
  configOptions: defaultOnNull(array(zInitialSessionConfigOption2), () => []).optional(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionArchiveFilter2 = union([
  literal("exclude"),
  literal("include"),
  literal("only"),
  string2()
]);
var zListSessionsRequest2 = object({
  cwd: zAbsolutePath.nullish(),
  cursor: zSessionListCursor.nullish(),
  archived: zSessionArchiveFilter2.nullish(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zDeleteSessionRequest2 = object({
  sessionId: zSessionId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zForkSessionRequest2 = object({
  sessionId: zSessionId2,
  cursorId: zCursorId2.nullish(),
  cwd: zAbsolutePath,
  additionalDirectories: defaultOnNull(array(zAbsolutePath), () => []).optional(),
  mcpServers: defaultOnNull(array(zMcpServer2), () => []).optional(),
  systemPrompt: zSystemPrompt2.nullish(),
  configOptions: defaultOnNull(array(zInitialSessionConfigOption2), () => []).optional(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zRewindSessionRequest2 = object({
  sessionId: zSessionId2,
  cursorId: zCursorId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zArchiveSessionRequest2 = object({
  sessionId: zSessionId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zUnarchiveSessionRequest2 = object({
  sessionId: zSessionId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionStatusRequest2 = object({
  sessionId: zSessionId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSessionOptionsRequest2 = object({
  cwd: zAbsolutePath,
  additionalDirectories: defaultOnNull(array(zAbsolutePath), () => []).optional(),
  sessionId: zSessionId2.nullish(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSetSessionTitleRequest2 = object({
  sessionId: zSessionId2,
  title: string2(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zReplayFromStart = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zReplayFrom = preserveCustomPayload(union([
  zReplayFromStart.and(object({
    type: literal("start")
  })),
  excludeKnownTags(object({
    type: string2()
  }), "type", ["start"])
]), "type", ["start"]);
var zResumeSessionRequest2 = object({
  sessionId: zSessionId2,
  cwd: zAbsolutePath,
  additionalDirectories: defaultOnNull(array(zAbsolutePath), () => []).optional(),
  mcpServers: defaultOnNull(array(zMcpServer2), () => []).optional(),
  replayFrom: zReplayFrom.nullish(),
  systemPrompt: zSystemPrompt2.nullish(),
  configOptions: defaultOnNull(array(zInitialSessionConfigOption2), () => []).optional(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCloseSessionRequest2 = object({
  sessionId: zSessionId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCancelToolCallRequest = object({
  sessionId: zSessionId2,
  toolCallId: zToolCallId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zCancelTerminalRequest = object({
  sessionId: zSessionId2,
  terminalId: zTerminalId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSetSessionConfigOptionRequest2 = preserveCustomPayload(intersection(union([
  object({
    type: literal("id"),
    value: zSessionConfigValueId2
  }),
  object({
    type: literal("boolean"),
    value: boolean2()
  }),
  excludeKnownTags(object({
    type: string2(),
    value: unknown()
  }), "type", ["boolean", "id"])
]), object({
  sessionId: zSessionId2,
  configId: zSessionConfigId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
})), "type", ["boolean", "id"]);
var zIdempotencyKey = string2().min(1).max(255);
var zPromptRequest2 = object({
  sessionId: zSessionId2,
  prompt: array(zContentBlock2).min(1),
  idempotencyKey: zIdempotencyKey.nullish(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zClientRequest2 = object({
  id: zRequestId2,
  method: string2(),
  params: union([
    zInitializeRequest2,
    zLoginAuthRequest,
    zListProvidersRequest2,
    zSetProviderRequest2,
    zDisableProviderRequest2,
    zLogoutAuthRequest,
    zAuthStatusRequest2,
    zQuotaStatusRequest2,
    zNewSessionRequest2,
    zListSessionsRequest2,
    zDeleteSessionRequest2,
    zForkSessionRequest2,
    zRewindSessionRequest2,
    zArchiveSessionRequest2,
    zUnarchiveSessionRequest2,
    zSessionStatusRequest2,
    zSessionOptionsRequest2,
    zSetSessionTitleRequest2,
    zResumeSessionRequest2,
    zCloseSessionRequest2,
    zCancelToolCallRequest,
    zCancelTerminalRequest,
    zSetSessionConfigOptionRequest2,
    zPromptRequest2,
    zExtRequest2
  ]).nullish()
});
var zCancelledPermissionOutcome = object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zSelectedPermissionOutcome2 = object({
  optionId: zPermissionOptionId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zRequestPermissionOutcome2 = preserveCustomPayload(union([
  zCancelledPermissionOutcome.and(object({
    outcome: literal("cancelled")
  })),
  zSelectedPermissionOutcome2.and(object({
    outcome: literal("selected")
  })),
  excludeKnownTags(object({
    outcome: string2()
  }), "outcome", ["cancelled", "selected"])
]), "outcome", ["cancelled", "selected"]);
var zRequestPermissionResponse2 = object({
  outcome: zRequestPermissionOutcome2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zElicitationContentValue2 = unknown();
var zElicitationAcceptAction2 = object({
  content: record(string2(), zElicitationContentValue2).nullish()
});
var zCreateElicitationResponse2 = preserveCustomPayload(intersection(union([
  zElicitationAcceptAction2.and(object({
    action: literal("accept")
  })),
  object({
    action: literal("decline")
  }),
  object({
    action: literal("cancel")
  }),
  excludeKnownTags(object({
    action: string2()
  }), "action", ["accept", "cancel", "decline"])
]), object({
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
})), "action", ["accept", "cancel", "decline"]);
var zMcpError2 = looseObject({
  code: int().min(-2147483648, {
    error: "Invalid value: Expected int32 to be >= -2147483648"
  }).max(2147483647, {
    error: "Invalid value: Expected int32 to be <= 2147483647"
  }),
  message: string2(),
  data: unknown().optional()
});
var zMessageMcpResponse2 = union([
  object({
    result: unknown(),
    _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
  }),
  object({
    error: zMcpError2,
    _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
  })
]);
var zClientResponse2 = union([
  object({
    id: zRequestId2,
    result: union([
      zRequestPermissionResponse2,
      zCreateElicitationResponse2,
      zMessageMcpResponse2,
      zExtResponse2
    ])
  }),
  object({
    id: union([wideInt(), string2()]).nullable(),
    error: zError2
  })
]);
var zCancelSessionNotification = object({
  sessionId: zSessionId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zMessageMcpNotification2 = object({
  serverId: zMcpServerAcpId2,
  requestId: zMcpRequestId2,
  method: string2(),
  params: record(string2(), unknown()).nullish(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zClientNotification2 = object({
  method: string2(),
  params: union([
    zCancelSessionNotification,
    zMessageMcpNotification2,
    zExtNotification2
  ]).nullish()
});
var zCancelRequestNotification2 = object({
  requestId: zRequestId2,
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zInitializeProxyRequest2 = zInitializeRequest2;
var zProxySuccessorRequest2 = object({
  method: string2(),
  params: unknown().optional(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zProxyRequest2 = object({
  id: zRequestId2,
  method: string2(),
  params: union([zInitializeProxyRequest2, zProxySuccessorRequest2]).nullish()
});
var zInitializeProxyResponse2 = zInitializeResponse2;
var zProxySuccessorResponse2 = unknown();
var zProxyResponse2 = union([
  object({
    id: zRequestId2,
    result: union([zInitializeProxyResponse2, zProxySuccessorResponse2])
  }),
  object({
    id: union([wideInt(), string2()]).nullable(),
    error: zError2
  })
]);
var zProxySuccessorNotification2 = object({
  method: string2(),
  params: unknown().optional(),
  _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
});
var zProxyNotification2 = object({
  method: string2(),
  params: zProxySuccessorNotification2.nullish()
});

// node_modules/.pnpm/@agentclientprotocol+sdk@2.15.0_zod@4.6.7/node_modules/@agentclientprotocol/sdk/dist/v2/unstable/schema/guards.gen.js
function tagOf(value, key) {
  return typeof value === "object" && value !== null ? value[key] : void 0;
}
var zGuardRequestPermissionSubjectToolCall = zToolCallPermissionSubject.and(object({ type: literal("tool_call") }));
var zGuardRequestPermissionSubjectCommand = zCommandPermissionSubject.and(object({
  toolCallId: zToolCallId2.nullish(),
  terminalId: zTerminalId2.nullish()
})).and(object({ type: literal("command") }));
var zGuardToolCallContentContent = zContent2.and(object({ type: literal("content") }));
var zGuardToolCallContentDiff = zDiff2.and(object({ patch: zDiffPatch.nullish() })).and(object({ type: literal("diff") }));
var zGuardToolCallContentTerminal = zTerminal2.and(object({ type: literal("terminal") }));
var zGuardToolCallContentSession = zSessionReference2.and(object({ type: literal("session") }));
var zGuardContentBlockText = zTextContent2.and(object({ annotations: zAnnotations2.nullish() })).and(object({ type: literal("text") }));
var zGuardContentBlockImage = zImageContent2.and(object({ annotations: zAnnotations2.nullish() })).and(object({ type: literal("image") }));
var zGuardContentBlockAudio = zAudioContent2.and(object({ annotations: zAnnotations2.nullish() })).and(object({ type: literal("audio") }));
var zGuardContentBlockResourceLink = zResourceLink2.and(object({
  mimeType: zMediaType.nullish(),
  annotations: zAnnotations2.nullish()
})).and(object({ type: literal("resource_link") }));
var zGuardContentBlockResource = zEmbeddedResource2.and(object({ annotations: zAnnotations2.nullish() })).and(object({ type: literal("resource") }));
var zGuardContentBlockSkill = zSkillReference.and(object({ type: literal("skill") }));
var zGuardDiffChangeAdd = zDiffPathChange.and(object({ operation: literal("add") }));
var zGuardDiffChangeDelete = zDiffPathChange.and(object({ operation: literal("delete") }));
var zGuardDiffChangeModify = zDiffPathChange.and(object({ operation: literal("modify") }));
var zGuardDiffChangeMove = zDiffPathPairChange.and(object({ operation: literal("move") }));
var zGuardDiffChangeCopy = zDiffPathPairChange.and(object({ operation: literal("copy") }));
var zGuardCreateElicitationRequestForm = zElicitationFormMode2.and(object({ mode: literal("form") })).and(object({ message: string2() }));
var zGuardCreateElicitationRequestUrl = zElicitationUrlMode2.and(object({ mode: literal("url") })).and(object({ message: string2() }));
var zGuardCreateElicitationRequestCustom = exactlyOneByRequiredKeys([zElicitationSessionScope2, zElicitationRequestScope2], [["sessionId"], ["requestId"]]).and(object({ message: string2() }));
var zGuardElicitationPropertySchemaString = zStringPropertySchema2.and(object({ type: literal("string") }));
var zGuardElicitationPropertySchemaNumber = zNumberPropertySchema2.and(object({ type: literal("number") }));
var zGuardElicitationPropertySchemaInteger = zIntegerPropertySchema2.and(object({ type: literal("integer") }));
var zGuardElicitationPropertySchemaBoolean = zBooleanPropertySchema2.and(object({ type: literal("boolean") }));
var zGuardElicitationPropertySchemaArray = zMultiSelectPropertySchema2.and(object({ type: literal("array") }));
var zGuardMultiSelectItemsString = zStringMultiSelectItems2.and(object({ type: literal("string") }));
var zGuardAuthMethodTerminal = zAuthMethodTerminal2.and(object({ type: literal("terminal") }));
var zGuardAuthMethodAgent = zAuthMethodAgent2.and(object({ type: literal("agent") }));
var zGuardAuthMethodCustom = object({
  methodId: zAuthMethodId2,
  name: string2()
});
var zGuardSessionConfigOptionSelect = zSessionConfigSelect2.and(object({ type: literal("select") })).and(object({ configId: zSessionConfigId2, name: string2() }));
var zGuardSessionConfigOptionBoolean = zSessionConfigBoolean2.and(object({ type: literal("boolean") })).and(object({ configId: zSessionConfigId2, name: string2() }));
var zGuardSessionConfigOptionCustom = object({
  configId: zSessionConfigId2,
  name: string2()
});
var zGuardAvailableCommandCommand = zCommand.and(object({ input: zAvailableCommandInput2.nullish() })).and(object({ type: literal("command") }));
var zGuardAvailableCommandSkill = zSkill.and(object({ path: zAbsolutePath.nullish() })).and(object({ type: literal("skill") }));
var zGuardAvailableCommandCustom = object({
  name: string2(),
  description: string2()
});
var zGuardAvailableCommandInputText = zTextCommandInput.and(object({ type: literal("text") }));
var zGuardStateUpdateRunning = zRunningStateUpdate2.and(object({ state: literal("running") }));
var zGuardStateUpdateIdle = zIdleStateUpdate2.and(object({ usage: zUsage2.nullish() })).and(object({ state: literal("idle") }));
var zGuardStateUpdateRequiresAction = zRequiresActionStateUpdate2.and(object({ state: literal("requires_action") }));
var zGuardStateUpdateUnknown = zUnknownStateUpdate2.and(object({ state: literal("unknown") }));
var zGuardBackgroundWorkTerminal = zBackgroundTerminal.and(object({ type: literal("terminal") }));
var zGuardBackgroundWorkToolCall = zBackgroundToolCall.and(object({ type: literal("tool_call") }));
var zGuardBackgroundWorkSubagent = zBackgroundSubagent.and(object({ type: literal("subagent") }));
var zGuardIdleStateUpdateEndTurn = object({
  stopReason: literal("end_turn")
});
var zGuardIdleStateUpdateMaxTokens = object({
  stopReason: literal("max_tokens")
});
var zGuardIdleStateUpdateMaxTurnRequests = object({
  stopReason: literal("max_turn_requests")
});
var zGuardIdleStateUpdateRefusal = object({
  stopReason: literal("refusal")
});
var zGuardIdleStateUpdateCancelled = object({
  stopReason: literal("cancelled")
});
var zGuardIdleStateUpdateError = zErrorStopReason2.and(object({ error: zError2.nullish() })).and(object({ stopReason: literal("error") }));
var zGuardIdleStateUpdateNone = object({ stopReason: _null3().optional() });
var zGuardSessionUpdateUserMessageChunk = zContentChunk2.and(object({ sessionUpdate: literal("user_message_chunk") }));
var zGuardSessionUpdateUserMessage = zUserMessage.and(object({ sessionUpdate: literal("user_message") }));
var zGuardSessionUpdateAgentMessageChunk = zContentChunk2.and(object({ sessionUpdate: literal("agent_message_chunk") }));
var zGuardSessionUpdateAgentMessage = zAgentMessage.and(object({ sessionUpdate: literal("agent_message") }));
var zGuardSessionUpdateAgentThoughtChunk = zContentChunk2.and(object({ sessionUpdate: literal("agent_thought_chunk") }));
var zGuardSessionUpdateAgentThought = zAgentThought.and(object({ sessionUpdate: literal("agent_thought") }));
var zGuardSessionUpdateStateUpdate = zStateUpdate2.and(object({ sessionUpdate: literal("state_update") }));
var zGuardSessionUpdateToolCallContentChunk = zToolCallContentChunk.and(object({ sessionUpdate: literal("tool_call_content_chunk") }));
var zGuardSessionUpdateToolCallUpdate = zToolCallUpdate2.and(object({
  kind: zToolKind2.nullish(),
  status: zToolCallStatus2.nullish(),
  capabilities: zToolCallCapabilities.nullish()
})).and(object({ sessionUpdate: literal("tool_call_update") }));
var zGuardSessionUpdateTerminalUpdate = zTerminalUpdate.and(object({
  cwd: zAbsolutePath.nullish(),
  output: zTerminalOutput.nullish(),
  exitStatus: zTerminalExitStatus2.nullish(),
  size: zTerminalSize.nullish(),
  capabilities: zTerminalCapabilities.nullish()
})).and(object({ sessionUpdate: literal("terminal_update") }));
var zGuardSessionUpdateTerminalOutputChunk = zTerminalOutputChunk.and(object({ sessionUpdate: literal("terminal_output_chunk") }));
var zGuardSessionUpdatePlanUpdate = zPlanUpdate2.and(object({ sessionUpdate: literal("plan_update") }));
var zGuardSessionUpdatePlanRemoved = zPlanRemoved2.and(object({ sessionUpdate: literal("plan_removed") }));
var zGuardSessionUpdateAvailableCommandsUpdate = zAvailableCommandsUpdate2.and(object({ sessionUpdate: literal("available_commands_update") }));
var zGuardSessionUpdateConfigOptionUpdate = zConfigOptionUpdate2.and(object({ sessionUpdate: literal("config_option_update") }));
var zGuardSessionUpdateSessionInfoUpdate = zSessionInfoUpdate2.and(object({ sessionUpdate: literal("session_info_update") }));
var zGuardSessionUpdateUsageUpdate = zUsageUpdate2.and(object({ cost: zCost2.nullish() })).and(object({ sessionUpdate: literal("usage_update") }));
var zGuardSessionUpdateNotice = zNotice2.and(object({ sessionUpdate: literal("notice") }));
var zGuardSessionUpdateCompactionUpdate = zCompactionUpdate2.and(object({ status: zCompactionStatus2.nullish() })).and(object({ sessionUpdate: literal("compaction_update") }));
var zGuardSessionUpdateCompactionSummaryChunk = zCompactionSummaryChunk2.and(object({ sessionUpdate: literal("compaction_summary_chunk") }));
var zGuardSessionUpdateReplayComplete = zReplayComplete.and(object({ sessionUpdate: literal("replay_complete") }));
var zGuardSessionUpdatePromptSuggestionsUpdate = zPromptSuggestionsUpdate2.and(object({ sessionUpdate: literal("prompt_suggestions_update") }));
var zGuardSessionUpdateCursorUpdate = zCursorUpdate2.and(object({ capabilities: zCursorCapabilities2.nullish() })).and(object({ sessionUpdate: literal("cursor_update") }));
var zGuardSessionUpdateSessionRewound = zSessionRewound2.and(object({ sessionUpdate: literal("session_rewound") }));
var zGuardSessionUpdateSubagentUpdate = zSubagentUpdate2.and(object({
  capabilities: zSubagentSessionCapabilities2.nullish(),
  state: zStateUpdate2.nullish()
})).and(object({ sessionUpdate: literal("subagent_update") }));
var zGuardSessionUpdateSessionMessage = zSessionMessage2.and(object({
  senderSessionId: zSessionId2.nullish(),
  recipientSessionId: zSessionId2.nullish(),
  senderMessageId: zMessageId2.nullish(),
  recipientMessageId: zMessageId2.nullish()
})).and(object({ sessionUpdate: literal("session_message") }));
var zGuardSessionUpdateSessionMessageChunk = zSessionMessageChunk2.and(object({ sessionUpdate: literal("session_message_chunk") }));
var zGuardPlanUpdateContentItems = zPlanItems2.and(object({ type: literal("items") }));
var zGuardPlanUpdateContentMarkdown = zPlanMarkdown2.and(object({ path: zAbsolutePath.nullish() })).and(object({ type: literal("markdown") }));
var zGuardPlanUpdateContentCustom = object({ planId: zPlanId2 });
var zGuardCursorAnchorUserMessage = zCursorMessageAnchor2.and(object({ type: literal("user_message") }));
var zGuardCursorAnchorAgentMessage = zCursorMessageAnchor2.and(object({ type: literal("agent_message") }));
var zGuardCursorAnchorAgentThought = zCursorMessageAnchor2.and(object({ type: literal("agent_thought") }));
var zGuardCursorAnchorSessionMessage = zCursorMessageAnchor2.and(object({ type: literal("session_message") }));
var zGuardCursorAnchorToolCall = zCursorToolCallAnchor2.and(object({ type: literal("tool_call") }));
var zGuardCursorAnchorCompaction = zCursorCompactionAnchor2.and(object({ type: literal("compaction") }));
var zGuardMcpServerHttp = zMcpServerHttp2.and(object({ type: literal("http") }));
var zGuardMcpServerAcp = zMcpServerAcp2.and(object({ type: literal("acp") }));
var zGuardMcpServerStdio = zMcpServerStdio2.and(object({ type: literal("stdio") }));
var zGuardInitialSessionConfigOptionId = object({ type: literal("id") }).and(object({ value: zSessionConfigValueId2 })).and(object({ configId: zSessionConfigId2 }));
var zGuardInitialSessionConfigOptionBoolean = object({ type: literal("boolean") }).and(object({ value: boolean2() })).and(object({ configId: zSessionConfigId2 }));
var zGuardInitialSessionConfigOptionCustom = object({ value: unknown() }).and(object({ configId: zSessionConfigId2 }));
var zGuardReplayFromStart = zReplayFromStart.and(object({ type: literal("start") }));
var zGuardSetSessionConfigOptionRequestId = object({ type: literal("id") }).and(object({ value: zSessionConfigValueId2 })).and(object({
  sessionId: zSessionId2,
  configId: zSessionConfigId2
}));
var zGuardSetSessionConfigOptionRequestBoolean = object({ type: literal("boolean") }).and(object({ value: boolean2() })).and(object({
  sessionId: zSessionId2,
  configId: zSessionConfigId2
}));
var zGuardSetSessionConfigOptionRequestCustom = object({ value: unknown() }).and(object({
  sessionId: zSessionId2,
  configId: zSessionConfigId2
}));
var zGuardRequestPermissionOutcomeCancelled = zCancelledPermissionOutcome.and(object({ outcome: literal("cancelled") }));
var zGuardRequestPermissionOutcomeSelected = zSelectedPermissionOutcome2.and(object({ outcome: literal("selected") }));
var zGuardCreateElicitationResponseAccept = zElicitationAcceptAction2.and(object({ action: literal("accept") }));
var zGuardCreateElicitationResponseDecline = object({
  action: literal("decline")
});
var zGuardCreateElicitationResponseCancel = object({
  action: literal("cancel")
});
var RequestPermissionSubject = {
  /** Narrow to the `tool_call` variant, validating its payload. */
  isToolCall(value) {
    return tagOf(value, "type") === "tool_call" && zGuardRequestPermissionSubjectToolCall.safeParse(value).success;
  },
  /** Narrow to the `command` variant, validating its payload. */
  isCommand(value) {
    return tagOf(value, "type") === "command" && zGuardRequestPermissionSubjectCommand.safeParse(value).success;
  },
  /**
   * Narrow to a custom or future variant: the `type` tag matches no known variant.
   *
   * TypeScript keeps the known variants in the narrowed union (they are
   * structural subtypes of the catch-all), so read vendor payload keys
   * via a widening cast: `(value as Record<string, unknown>).someKey`.
   */
  isCustom(value) {
    const tag = tagOf(value, "type");
    return typeof tag === "string" && !["command", "tool_call"].includes(tag);
  }
};
var ToolCallContent = {
  /** Narrow to the `content` variant, validating its payload. */
  isContent(value) {
    return tagOf(value, "type") === "content" && zGuardToolCallContentContent.safeParse(value).success;
  },
  /** Narrow to the `diff` variant, validating its payload. */
  isDiff(value) {
    return tagOf(value, "type") === "diff" && zGuardToolCallContentDiff.safeParse(value).success;
  },
  /** Narrow to the `terminal` variant, validating its payload. */
  isTerminal(value) {
    return tagOf(value, "type") === "terminal" && zGuardToolCallContentTerminal.safeParse(value).success;
  },
  /** Narrow to the `session` variant, validating its payload. */
  isSession(value) {
    return tagOf(value, "type") === "session" && zGuardToolCallContentSession.safeParse(value).success;
  },
  /**
   * Narrow to a custom or future variant: the `type` tag matches no known variant.
   *
   * TypeScript keeps the known variants in the narrowed union (they are
   * structural subtypes of the catch-all), so read vendor payload keys
   * via a widening cast: `(value as Record<string, unknown>).someKey`.
   */
  isCustom(value) {
    const tag = tagOf(value, "type");
    return typeof tag === "string" && !["content", "diff", "session", "terminal"].includes(tag);
  }
};
var ContentBlock = {
  /** Narrow to the `text` variant, validating its payload. */
  isText(value) {
    return tagOf(value, "type") === "text" && zGuardContentBlockText.safeParse(value).success;
  },
  /** Narrow to the `image` variant, validating its payload. */
  isImage(value) {
    return tagOf(value, "type") === "image" && zGuardContentBlockImage.safeParse(value).success;
  },
  /** Narrow to the `audio` variant, validating its payload. */
  isAudio(value) {
    return tagOf(value, "type") === "audio" && zGuardContentBlockAudio.safeParse(value).success;
  },
  /** Narrow to the `resource_link` variant, validating its payload. */
  isResourceLink(value) {
    return tagOf(value, "type") === "resource_link" && zGuardContentBlockResourceLink.safeParse(value).success;
  },
  /** Narrow to the `resource` variant, validating its payload. */
  isResource(value) {
    return tagOf(value, "type") === "resource" && zGuardContentBlockResource.safeParse(value).success;
  },
  /** Narrow to the `skill` variant, validating its payload. */
  isSkill(value) {
    return tagOf(value, "type") === "skill" && zGuardContentBlockSkill.safeParse(value).success;
  },
  /**
   * Narrow to a custom or future variant: the `type` tag matches no known variant.
   *
   * TypeScript keeps the known variants in the narrowed union (they are
   * structural subtypes of the catch-all), so read vendor payload keys
   * via a widening cast: `(value as Record<string, unknown>).someKey`.
   */
  isCustom(value) {
    const tag = tagOf(value, "type");
    return typeof tag === "string" && ![
      "audio",
      "image",
      "resource",
      "resource_link",
      "skill",
      "text"
    ].includes(tag);
  }
};
var SessionConfigOption = {
  /** Narrow to the `select` variant, validating its payload. */
  isSelect(value) {
    return tagOf(value, "type") === "select" && zGuardSessionConfigOptionSelect.safeParse(value).success;
  },
  /** Narrow to the `boolean` variant, validating its payload. */
  isBoolean(value) {
    return tagOf(value, "type") === "boolean" && zGuardSessionConfigOptionBoolean.safeParse(value).success;
  },
  /**
   * Narrow to a custom or future variant: the `type` tag matches no known variant, with a valid payload.
   *
   * TypeScript keeps the known variants in the narrowed union (they are
   * structural subtypes of the catch-all), so read vendor payload keys
   * via a widening cast: `(value as Record<string, unknown>).someKey`.
   */
  isCustom(value) {
    const tag = tagOf(value, "type");
    return typeof tag === "string" && !["boolean", "select"].includes(tag) && zGuardSessionConfigOptionCustom.safeParse(value).success;
  }
};
var StateUpdate = {
  /** Narrow to the `running` variant, validating its payload. */
  isRunning(value) {
    return tagOf(value, "state") === "running" && zGuardStateUpdateRunning.safeParse(value).success;
  },
  /** Narrow to the `idle` variant, validating its payload. */
  isIdle(value) {
    return tagOf(value, "state") === "idle" && zGuardStateUpdateIdle.safeParse(value).success;
  },
  /** Narrow to the `requires_action` variant, validating its payload. */
  isRequiresAction(value) {
    return tagOf(value, "state") === "requires_action" && zGuardStateUpdateRequiresAction.safeParse(value).success;
  },
  /** Narrow to the `unknown` variant, validating its payload. */
  isUnknown(value) {
    return tagOf(value, "state") === "unknown" && zGuardStateUpdateUnknown.safeParse(value).success;
  },
  /**
   * Narrow to a custom or future variant: the `state` tag matches no known variant.
   *
   * TypeScript keeps the known variants in the narrowed union (they are
   * structural subtypes of the catch-all), so read vendor payload keys
   * via a widening cast: `(value as Record<string, unknown>).someKey`.
   */
  isCustom(value) {
    const tag = tagOf(value, "state");
    return typeof tag === "string" && !["idle", "requires_action", "running", "unknown"].includes(tag);
  }
};
var BackgroundWork = {
  /** Narrow to the `terminal` variant, validating its payload. */
  isTerminal(value) {
    return tagOf(value, "type") === "terminal" && zGuardBackgroundWorkTerminal.safeParse(value).success;
  },
  /** Narrow to the `tool_call` variant, validating its payload. */
  isToolCall(value) {
    return tagOf(value, "type") === "tool_call" && zGuardBackgroundWorkToolCall.safeParse(value).success;
  },
  /** Narrow to the `subagent` variant, validating its payload. */
  isSubagent(value) {
    return tagOf(value, "type") === "subagent" && zGuardBackgroundWorkSubagent.safeParse(value).success;
  },
  /**
   * Narrow to a custom or future variant: the `type` tag matches no known variant.
   *
   * TypeScript keeps the known variants in the narrowed union (they are
   * structural subtypes of the catch-all), so read vendor payload keys
   * via a widening cast: `(value as Record<string, unknown>).someKey`.
   */
  isCustom(value) {
    const tag = tagOf(value, "type");
    return typeof tag === "string" && !["subagent", "terminal", "tool_call"].includes(tag);
  }
};
var SessionUpdate = {
  /** Narrow to the `user_message_chunk` variant, validating its payload. */
  isUserMessageChunk(value) {
    return tagOf(value, "sessionUpdate") === "user_message_chunk" && zGuardSessionUpdateUserMessageChunk.safeParse(value).success;
  },
  /** Narrow to the `user_message` variant, validating its payload. */
  isUserMessage(value) {
    return tagOf(value, "sessionUpdate") === "user_message" && zGuardSessionUpdateUserMessage.safeParse(value).success;
  },
  /** Narrow to the `agent_message_chunk` variant, validating its payload. */
  isAgentMessageChunk(value) {
    return tagOf(value, "sessionUpdate") === "agent_message_chunk" && zGuardSessionUpdateAgentMessageChunk.safeParse(value).success;
  },
  /** Narrow to the `agent_message` variant, validating its payload. */
  isAgentMessage(value) {
    return tagOf(value, "sessionUpdate") === "agent_message" && zGuardSessionUpdateAgentMessage.safeParse(value).success;
  },
  /** Narrow to the `agent_thought_chunk` variant, validating its payload. */
  isAgentThoughtChunk(value) {
    return tagOf(value, "sessionUpdate") === "agent_thought_chunk" && zGuardSessionUpdateAgentThoughtChunk.safeParse(value).success;
  },
  /** Narrow to the `agent_thought` variant, validating its payload. */
  isAgentThought(value) {
    return tagOf(value, "sessionUpdate") === "agent_thought" && zGuardSessionUpdateAgentThought.safeParse(value).success;
  },
  /** Narrow to the `state_update` variant, validating its payload. */
  isStateUpdate(value) {
    return tagOf(value, "sessionUpdate") === "state_update" && zGuardSessionUpdateStateUpdate.safeParse(value).success;
  },
  /** Narrow to the `tool_call_content_chunk` variant, validating its payload. */
  isToolCallContentChunk(value) {
    return tagOf(value, "sessionUpdate") === "tool_call_content_chunk" && zGuardSessionUpdateToolCallContentChunk.safeParse(value).success;
  },
  /** Narrow to the `tool_call_update` variant, validating its payload. */
  isToolCallUpdate(value) {
    return tagOf(value, "sessionUpdate") === "tool_call_update" && zGuardSessionUpdateToolCallUpdate.safeParse(value).success;
  },
  /** Narrow to the `terminal_update` variant, validating its payload. */
  isTerminalUpdate(value) {
    return tagOf(value, "sessionUpdate") === "terminal_update" && zGuardSessionUpdateTerminalUpdate.safeParse(value).success;
  },
  /** Narrow to the `terminal_output_chunk` variant, validating its payload. */
  isTerminalOutputChunk(value) {
    return tagOf(value, "sessionUpdate") === "terminal_output_chunk" && zGuardSessionUpdateTerminalOutputChunk.safeParse(value).success;
  },
  /** Narrow to the `plan_update` variant, validating its payload. */
  isPlanUpdate(value) {
    return tagOf(value, "sessionUpdate") === "plan_update" && zGuardSessionUpdatePlanUpdate.safeParse(value).success;
  },
  /** Narrow to the `plan_removed` variant, validating its payload. */
  isPlanRemoved(value) {
    return tagOf(value, "sessionUpdate") === "plan_removed" && zGuardSessionUpdatePlanRemoved.safeParse(value).success;
  },
  /** Narrow to the `available_commands_update` variant, validating its payload. */
  isAvailableCommandsUpdate(value) {
    return tagOf(value, "sessionUpdate") === "available_commands_update" && zGuardSessionUpdateAvailableCommandsUpdate.safeParse(value).success;
  },
  /** Narrow to the `config_option_update` variant, validating its payload. */
  isConfigOptionUpdate(value) {
    return tagOf(value, "sessionUpdate") === "config_option_update" && zGuardSessionUpdateConfigOptionUpdate.safeParse(value).success;
  },
  /** Narrow to the `session_info_update` variant, validating its payload. */
  isSessionInfoUpdate(value) {
    return tagOf(value, "sessionUpdate") === "session_info_update" && zGuardSessionUpdateSessionInfoUpdate.safeParse(value).success;
  },
  /** Narrow to the `usage_update` variant, validating its payload. */
  isUsageUpdate(value) {
    return tagOf(value, "sessionUpdate") === "usage_update" && zGuardSessionUpdateUsageUpdate.safeParse(value).success;
  },
  /** Narrow to the `notice` variant, validating its payload. */
  isNotice(value) {
    return tagOf(value, "sessionUpdate") === "notice" && zGuardSessionUpdateNotice.safeParse(value).success;
  },
  /** Narrow to the `compaction_update` variant, validating its payload. */
  isCompactionUpdate(value) {
    return tagOf(value, "sessionUpdate") === "compaction_update" && zGuardSessionUpdateCompactionUpdate.safeParse(value).success;
  },
  /** Narrow to the `compaction_summary_chunk` variant, validating its payload. */
  isCompactionSummaryChunk(value) {
    return tagOf(value, "sessionUpdate") === "compaction_summary_chunk" && zGuardSessionUpdateCompactionSummaryChunk.safeParse(value).success;
  },
  /** Narrow to the `replay_complete` variant, validating its payload. */
  isReplayComplete(value) {
    return tagOf(value, "sessionUpdate") === "replay_complete" && zGuardSessionUpdateReplayComplete.safeParse(value).success;
  },
  /** Narrow to the `prompt_suggestions_update` variant, validating its payload. */
  isPromptSuggestionsUpdate(value) {
    return tagOf(value, "sessionUpdate") === "prompt_suggestions_update" && zGuardSessionUpdatePromptSuggestionsUpdate.safeParse(value).success;
  },
  /** Narrow to the `cursor_update` variant, validating its payload. */
  isCursorUpdate(value) {
    return tagOf(value, "sessionUpdate") === "cursor_update" && zGuardSessionUpdateCursorUpdate.safeParse(value).success;
  },
  /** Narrow to the `session_rewound` variant, validating its payload. */
  isSessionRewound(value) {
    return tagOf(value, "sessionUpdate") === "session_rewound" && zGuardSessionUpdateSessionRewound.safeParse(value).success;
  },
  /** Narrow to the `subagent_update` variant, validating its payload. */
  isSubagentUpdate(value) {
    return tagOf(value, "sessionUpdate") === "subagent_update" && zGuardSessionUpdateSubagentUpdate.safeParse(value).success;
  },
  /** Narrow to the `session_message` variant, validating its payload. */
  isSessionMessage(value) {
    return tagOf(value, "sessionUpdate") === "session_message" && zGuardSessionUpdateSessionMessage.safeParse(value).success;
  },
  /** Narrow to the `session_message_chunk` variant, validating its payload. */
  isSessionMessageChunk(value) {
    return tagOf(value, "sessionUpdate") === "session_message_chunk" && zGuardSessionUpdateSessionMessageChunk.safeParse(value).success;
  },
  /**
   * Narrow to a custom or future variant: the `sessionUpdate` tag matches no known variant.
   *
   * TypeScript keeps the known variants in the narrowed union (they are
   * structural subtypes of the catch-all), so read vendor payload keys
   * via a widening cast: `(value as Record<string, unknown>).someKey`.
   */
  isCustom(value) {
    const tag = tagOf(value, "sessionUpdate");
    return typeof tag === "string" && ![
      "agent_message",
      "agent_message_chunk",
      "agent_thought",
      "agent_thought_chunk",
      "available_commands_update",
      "compaction_summary_chunk",
      "compaction_update",
      "config_option_update",
      "cursor_update",
      "notice",
      "plan_removed",
      "plan_update",
      "prompt_suggestions_update",
      "replay_complete",
      "session_info_update",
      "session_message",
      "session_message_chunk",
      "session_rewound",
      "state_update",
      "subagent_update",
      "terminal_output_chunk",
      "terminal_update",
      "tool_call_content_chunk",
      "tool_call_update",
      "usage_update",
      "user_message",
      "user_message_chunk"
    ].includes(tag);
  }
};

// node_modules/.pnpm/@agentclientprotocol+sdk@2.15.0_zod@4.6.7/node_modules/@agentclientprotocol/sdk/dist/v2/bindings.js
function emptyObjectResponse2(response) {
  return response ?? {};
}
var knownProtocolMethods = /* @__PURE__ */ new Set([
  ...Object.values(AGENT_METHODS2),
  ...Object.values(CLIENT_METHODS2),
  ...Object.values(PROTOCOL_METHODS2)
]);
function assertV2MethodDirection(method, builtIns, kind, allowProtocolNotification = false) {
  if (Object.hasOwn(builtIns, method) || allowProtocolNotification && method === PROTOCOL_METHODS2.cancel_request) {
    return;
  }
  if (knownProtocolMethods.has(method)) {
    throw new TypeError(`ACP v2 ${kind} method '${method}' is not valid in this direction`);
  }
}
function assertUnrecognizedV2Method(method, kind) {
  if (knownProtocolMethods.has(method)) {
    throw new TypeError(`Cannot replace the built-in ACP v2 ${kind} parser for '${method}'`);
  }
}
var UNKNOWN_IMPLEMENTATION = {
  name: "unknown",
  version: "unknown"
};
function readInitializeProtocolVersion(params) {
  return received2(zProtocolVersion2).parse(isPlainObject2(params) ? params["protocolVersion"] : void 0);
}
function parseV2InitializeRequest(params) {
  const protocolVersion = readInitializeProtocolVersion(params);
  if (protocolVersion < PROTOCOL_VERSION2) {
    throw RequestError.unsupportedProtocolVersion(protocolVersion, [
      PROTOCOL_VERSION2
    ]);
  }
  const lenient = protocolVersion > PROTOCOL_VERSION2 && isPlainObject2(params);
  const request = received2(zInitializeRequest2).parse(lenient && !zImplementation2.safeParse(params["info"]).success ? { ...params, info: UNKNOWN_IMPLEMENTATION } : params);
  return structuredClone({
    ...request,
    protocolVersion: PROTOCOL_VERSION2
  });
}
function isPlainObject2(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function normalizeOutgoingV2InitializeRequest(params) {
  const request = typeof params === "object" && params !== null && !Array.isArray(params) ? params : {};
  const outgoing = {
    ...request,
    protocolVersion: PROTOCOL_VERSION2
  };
  const parsed = parseV2InitializeRequest(outgoing);
  return {
    wire: structuredClone(outgoing),
    parsed
  };
}
function mapV2InitializeResponse(response) {
  const parsed = received2(zInitializeResponse2).parse(response);
  if (parsed.protocolVersion !== PROTOCOL_VERSION2) {
    throw RequestError.invalidRequest({
      expectedProtocolVersion: PROTOCOL_VERSION2,
      receivedProtocolVersion: parsed.protocolVersion
    }, `The v2 API only supports protocol version ${PROTOCOL_VERSION2}`);
  }
  return structuredClone(parsed);
}
function serializeV2InitializeResponse(response) {
  mapV2InitializeResponse(response);
  return structuredClone(response);
}
function cloneInitialization(initialization) {
  return structuredClone(initialization);
}
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}
var InitializationState = class {
  phase = "uninitialized";
  request;
  snapshot;
  otherRequestSeen = false;
  attempt = deferred();
  barrier = deferred();
  constructor() {
    void this.barrier.promise.catch(() => {
    });
    this.attempt.resolve();
  }
  get status() {
    return this.phase;
  }
  get initialized() {
    return this.barrier.promise.then(() => this.attempt.promise).then(() => cloneInitialization(this.snapshot));
  }
  /**
   * Returns why `initialize` cannot start now, or `undefined` if it can.
   */
  beginError() {
    if (this.phase === "initializing") {
      return RequestError.invalidRequest("ACP v2 initialize is already in progress");
    }
    if (this.phase === "failed") {
      return RequestError.invalidRequest("ACP v2 connection initialization failed");
    }
    if (this.phase === "initialized" && this.otherRequestSeen) {
      return RequestError.invalidRequest("ACP v2 initialize must not be repeated after other requests");
    }
    return void 0;
  }
  begin(request) {
    const error2 = this.beginError();
    if (error2) {
      throw error2;
    }
    const requestSnapshot = structuredClone(request);
    this.request = requestSnapshot;
    this.phase = "initializing";
    this.attempt = deferred();
  }
  complete(response) {
    if (this.phase !== "initializing" || !this.request) {
      throw RequestError.invalidRequest("ACP v2 initialization is not in progress");
    }
    const initialization = {
      request: structuredClone(this.request),
      response: structuredClone(response)
    };
    this.snapshot = initialization;
    this.request = void 0;
    this.phase = "initialized";
    this.barrier.resolve(initialization);
    this.attempt.resolve();
  }
  /**
   * Whether an `initialize` exchange has completed, including while a repeat
   * is in progress.
   */
  get hasInitialized() {
    return this.snapshot !== void 0 && this.phase !== "failed";
  }
  /**
   * Fails the initialize attempt in progress. A failed repeat keeps the
   * previous initialization; a failed first attempt leaves the connection
   * uninitialized so `initialize` can be sent again.
   */
  failAttempt() {
    if (this.phase !== "initializing") {
      return;
    }
    this.phase = this.snapshot ? "initialized" : "uninitialized";
    this.request = void 0;
    this.attempt.resolve();
  }
  /**
   * Fails initialization for good, such as when the connection closes before
   * it was initialized. A failed repeat keeps the previous initialization.
   */
  fail(error2) {
    if (this.phase === "initializing" && this.snapshot) {
      this.failAttempt();
      return;
    }
    if (this.phase === "uninitialized" || this.phase === "initializing") {
      this.phase = "failed";
      this.request = void 0;
      this.barrier.reject(error2 ?? RequestError.invalidRequest("ACP v2 connection initialization failed"));
      this.attempt.resolve();
    }
  }
  /**
   * Records a request other than `initialize`, after which `initialize` may
   * no longer be repeated.
   */
  noteRequest() {
    if (this.phase === "initializing" || this.phase === "initialized") {
      this.otherRequestSeen = true;
    }
  }
  waitUntilInitialized(method) {
    if (this.phase === "initialized") {
      return Promise.resolve();
    }
    if (this.phase === "initializing") {
      return this.attempt.promise.then(() => this.waitUntilInitialized(method));
    }
    if (this.phase === "failed") {
      return this.barrier.promise.then(() => {
      });
    }
    return Promise.reject(initializationUnavailable(method));
  }
};
var initializationStates = /* @__PURE__ */ new WeakMap();
function initializationState(cx) {
  let state = initializationStates.get(cx);
  if (!state) {
    state = new InitializationState();
    initializationStates.set(cx, state);
    if (cx.signal.aborted) {
      state.fail(cx.signal.reason);
    } else {
      cx.signal.addEventListener("abort", () => state?.fail(cx.signal.reason), {
        once: true
      });
    }
  }
  return state;
}
function initializationUnavailable(method) {
  return RequestError.invalidRequest(`ACP v2 connection must be initialized before '${method}'`);
}
async function blockUninitializedIncoming(message) {
  return rejectIncoming(message, initializationUnavailable(message.method));
}
async function rejectIncoming(message, error2) {
  if (message.kind === "request") {
    await message.responder.respondWithError(error2);
  }
  return Handled.yes();
}
async function rejectInvalidRequestId(message) {
  if (message.kind !== "request" || isV2RequestId(message.raw.id)) {
    return void 0;
  }
  await respondWithNullId(message.responder, RequestError.invalidRequest(void 0, "ACP v2 request IDs must be strings or integers"));
  return Handled.yes();
}
async function waitUntilInitializedIncoming(message, state) {
  if (state.status === "initialized") {
    return Handled.no(message);
  }
  if (state.status === "initializing") {
    try {
      await state.waitUntilInitialized(message.method);
    } catch {
      return blockUninitializedIncoming(message);
    }
    return Handled.no(message);
  }
  return blockUninitializedIncoming(message);
}
function agentInitializationGuard() {
  return {
    async handleMessage(message, cx) {
      const invalidId = await rejectInvalidRequestId(message);
      if (invalidId) {
        return invalidId;
      }
      const state = initializationState(cx);
      if (message.kind === "notification") {
        if (message.method === PROTOCOL_METHODS2.cancel_request || !state.hasInitialized) {
          return Handled.yes();
        }
        return waitUntilInitializedIncoming(message, state);
      }
      if (message.method === AGENT_METHODS2.initialize) {
        const beginError = state.beginError();
        if (beginError) {
          return rejectIncoming(message, beginError);
        }
        state.begin(parseV2InitializeRequest(message.params));
        return Handled.no(message);
      }
      if (state.status === "initialized") {
        state.noteRequest();
        return Handled.no(message);
      }
      return blockUninitializedIncoming(message);
    },
    describe: () => "agent-initialization"
  };
}
function clientInitializationGuard() {
  return {
    async handleMessage(message, cx) {
      const invalidId = await rejectInvalidRequestId(message);
      if (invalidId) {
        return invalidId;
      }
      const state = initializationState(cx);
      if (message.kind === "notification" && message.method === PROTOCOL_METHODS2.cancel_request) {
        return Handled.yes();
      }
      return waitUntilInitializedIncoming(message, state);
    },
    describe: () => "client-initialization"
  };
}
function parseRequestResponse(spec, response) {
  return parseParams(spec.response, response);
}
function isStream2(value) {
  return typeof value === "object" && value !== null && "readable" in value && "writable" in value;
}
function memoryStreamPair2() {
  const leftToRight = new TransformStream();
  const rightToLeft = new TransformStream();
  return [
    {
      readable: rightToLeft.readable,
      writable: leftToRight.writable
    },
    {
      readable: leftToRight.readable,
      writable: rightToLeft.writable
    }
  ];
}
var MCP_TRANSPORT_CAPABILITIES = Object.keys(zMcpCapabilities2.shape).filter((key) => key !== "_meta");
var startActiveSession2 = /* @__PURE__ */ Symbol("startActiveSession");
var routeActiveSessionUpdate = /* @__PURE__ */ Symbol("routeActiveSessionUpdate");
var AcpContext2 = class {
  cx;
  currentRequestId;
  /** @internal */
  constructor(cx, currentRequestId) {
    this.cx = cx;
    this.currentRequestId = currentRequestId;
  }
  /**
   * Validated initialize exchange, once this connection is initialized.
   */
  get initialized() {
    return initializationState(this.cx).initialized;
  }
  /** @internal */
  get initializationLifecycle() {
    return initializationState(this.cx);
  }
  /**
   * JSON-RPC id of the request currently being handled.
   *
   * This is `undefined` for notification handlers and for contexts created
   * outside an inbound request, such as `connect(...)` and `connectWith(...)`.
   */
  get requestId() {
    return this.currentRequestId;
  }
  /** @internal */
  get connectionContext() {
    return this.cx;
  }
  /** @hidden SDK helpers use this to identify the connection. */
  [connectionContextOf]() {
    return this.cx;
  }
  /** @internal */
  sendRequest(method, params, mapResponse, options) {
    return this.cx.sendRequest(method, params, mapResponse, options);
  }
  /** @internal */
  sendNotification(method, params) {
    return this.cx.sendNotification(method, params);
  }
  /** @internal */
  addDynamicHandler(handler) {
    return this.cx.addDynamicHandler(handler);
  }
};
var AgentContext2 = class _AgentContext extends AcpContext2 {
  constructor(cx, requestId) {
    super(cx, requestId);
  }
  /** @internal */
  static create(cx, requestId) {
    return new _AgentContext(cx, requestId);
  }
  request(method, params, options) {
    assertV2MethodDirection(method, clientRequestSpecsByMethod2, "request");
    const spec = clientRequestSpecsByMethod2[method];
    return this.initializationLifecycle.waitUntilInitialized(method).then(() => this.sendRequest(method, params, spec ? (response) => parseRequestResponse(spec, response) : void 0, options));
  }
  notify(method, params) {
    assertV2MethodDirection(method, clientNotificationSpecsByMethod2, "notification", true);
    return this.initializationLifecycle.waitUntilInitialized(method).then(() => this.sendNotification(method, params));
  }
};
var ClientContext2 = class _ClientContext extends AcpContext2 {
  closeOnInitializationFailure;
  constructor(cx, requestId, closeOnInitializationFailure) {
    super(cx, requestId);
    this.closeOnInitializationFailure = closeOnInitializationFailure;
  }
  /** @internal */
  static create(cx, requestId, closeOnInitializationFailure) {
    return new _ClientContext(cx, requestId, closeOnInitializationFailure);
  }
  /** @internal */
  [startActiveSession2](params, options) {
    return this.request(AGENT_METHODS2.session_new, params, options).then((response) => this.attachSession(response));
  }
  buildSession(cwdOrRequest) {
    if (typeof cwdOrRequest === "string") {
      return SessionBuilder2.create(this, {
        cwd: cwdOrRequest,
        mcpServers: []
      });
    }
    return SessionBuilder2.create(this, cwdOrRequest);
  }
  /**
   * Builds active-session helpers around a `session/new` response.
   */
  attachSession(response) {
    const updates = new AsyncQueue2();
    const closeSignal = this.connectionContext.signal;
    const failUpdatesOnClose = () => {
      updates.fail(closeSignal.reason ?? new Error("ACP connection closed"));
    };
    if (closeSignal.aborted) {
      failUpdatesOnClose();
    } else {
      closeSignal.addEventListener("abort", failUpdatesOnClose);
    }
    const registrations = [];
    const session = ActiveSession2.create(this, response, updates, registrations);
    registrations.push(sessionUpdateRouter2(this.connectionContext).attach(response, {
      enqueue: (message) => session[routeActiveSessionUpdate](message)
    }), new HandlerRegistration(() => {
      closeSignal.removeEventListener("abort", failUpdatesOnClose);
    }));
    return session;
  }
  request(method, params, options) {
    assertV2MethodDirection(method, agentRequestSpecsByMethod2, "request");
    const spec = agentRequestSpecsByMethod2[method];
    const state = this.initializationLifecycle;
    if (method === AGENT_METHODS2.initialize) {
      const { wire: request, parsed } = normalizeOutgoingV2InitializeRequest(params);
      state.begin(parsed);
      let response;
      let unusableResponse = false;
      try {
        response = this.sendRequest(method, request, (value) => {
          try {
            const parsed2 = parseRequestResponse(spec, value);
            state.complete(parsed2);
            return parsed2;
          } catch (error2) {
            unusableResponse = true;
            throw error2;
          }
        }, options);
      } catch (error2) {
        this.failInitialization(error2);
        throw error2;
      }
      void response.catch((error2) => {
        if (state.status === "initializing") {
          if (unusableResponse) {
            this.failInitialization(error2);
          } else {
            state.failAttempt();
          }
        }
      });
      return response;
    }
    state.noteRequest();
    const mapResponse = spec ? (response) => parseRequestResponse(spec, response) : void 0;
    return state.waitUntilInitialized(method).then(() => treatSessionNotFoundAsSuccess(method, this.sendRequest(method, params, mapResponse, options), () => mapResponse ? mapResponse({}) : {}));
  }
  /**
   * Fails an initialize attempt. Closes the connection unless a previous
   * initialization remains in effect.
   */
  failInitialization(error2) {
    const state = this.initializationLifecycle;
    state.fail(error2);
    if (state.status === "failed") {
      this.closeOnInitializationFailure?.(error2);
    }
  }
  notify(method, params) {
    assertV2MethodDirection(method, agentNotificationSpecsByMethod2, "notification", true);
    return this.initializationLifecycle.waitUntilInitialized(method).then(() => this.sendNotification(method, params));
  }
};
var AcpConnectionHandle2 = class {
  connection;
  constructor(connection) {
    this.connection = connection;
  }
  get initialized() {
    return initializationState(this.connection.getContext()).initialized;
  }
  get signal() {
    return this.connection.signal;
  }
  get closed() {
    return this.connection.closed;
  }
  close(error2) {
    this.connection.close(error2);
  }
};
var AgentConnectionHandle2 = class extends AcpConnectionHandle2 {
  connectHandlers;
  client;
  didStartConnectHandlers = false;
  constructor(connection, connectHandlers = []) {
    super(connection);
    this.connectHandlers = connectHandlers;
    this.client = AgentContext2.create(connection.getContext());
  }
  /** @internal */
  startConnectHandlers() {
    if (this.didStartConnectHandlers) {
      return;
    }
    this.didStartConnectHandlers = true;
    runConnectHandlers2(this, this.connectHandlers);
  }
};
var ClientConnectionHandle2 = class extends AcpConnectionHandle2 {
  connectHandlers;
  agent;
  didStartConnectHandlers = false;
  constructor(connection, connectHandlers = []) {
    super(connection);
    this.connectHandlers = connectHandlers;
    this.agent = ClientContext2.create(connection.getContext(), void 0, (error2) => connection.close(error2));
  }
  /** @internal */
  startConnectHandlers() {
    if (this.didStartConnectHandlers) {
      return;
    }
    this.didStartConnectHandlers = true;
    runConnectHandlers2(this, this.connectHandlers);
  }
};
function agentConnection2(connection, connectHandlers = []) {
  return new AgentConnectionHandle2(connection, connectHandlers);
}
function clientConnection2(connection, connectHandlers = []) {
  return new ClientConnectionHandle2(connection, connectHandlers);
}
var AsyncQueue2 = class {
  values = [];
  waiters = [];
  failed = false;
  failure;
  enqueue(value) {
    if (this.failed) {
      return;
    }
    const waiter = this.waiters.shift();
    if (waiter) {
      waiter.resolve(value);
    } else {
      this.values.push(value);
    }
  }
  fail(error2) {
    if (this.failed) {
      return;
    }
    this.failed = true;
    this.failure = error2;
    for (const waiter of this.waiters.splice(0)) {
      waiter.reject(error2);
    }
  }
  next(signal) {
    if (signal?.aborted) {
      return Promise.reject(signal.reason);
    }
    if (this.values.length > 0) {
      return Promise.resolve(this.values.shift());
    }
    if (this.failed) {
      return Promise.reject(this.failure);
    }
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        signal?.removeEventListener("abort", onAbort);
      };
      const waiter = {
        resolve: (value) => {
          cleanup();
          resolve(value);
        },
        reject: (error2) => {
          cleanup();
          reject(error2);
        }
      };
      const onAbort = () => {
        const index = this.waiters.indexOf(waiter);
        if (index >= 0) {
          this.waiters.splice(index, 1);
        }
        waiter.reject(signal?.reason);
      };
      this.waiters.push(waiter);
      signal?.addEventListener("abort", onAbort, { once: true });
      if (signal?.aborted) {
        onAbort();
      }
    });
  }
};
function applyCancelCapability(cancellable, id, capabilities) {
  if (capabilities === void 0) {
    return;
  }
  if (capabilities?.cancel != null) {
    cancellable.add(id);
  } else {
    cancellable.delete(id);
  }
}
function cloneNewSessionRequest2(request) {
  return structuredClone(request);
}
var SessionBuilder2 = class _SessionBuilder {
  cx;
  request;
  constructor(cx, request) {
    this.cx = cx;
    this.request = cloneNewSessionRequest2(request);
  }
  /** @internal */
  static create(cx, request) {
    return new _SessionBuilder(cx, request);
  }
  /**
   * Returns the `session/new` request that will be sent.
   *
   * The returned object is a defensive copy, so mutating it does not change the
   * builder.
   */
  toRequest() {
    return cloneNewSessionRequest2(this.request);
  }
  /**
   * Replaces the additional workspace roots for this session.
   *
   * `additionalDirectories` expand the session's file-system scope without
   * changing `cwd`. Each path should be absolute.
   */
  withAdditionalDirectories(additionalDirectories) {
    this.request = {
      ...this.request,
      additionalDirectories: [...additionalDirectories]
    };
    return this;
  }
  /**
   * Adds one MCP server to the `session/new` request.
   */
  withMcpServer(mcpServer) {
    this.request = {
      ...this.request,
      mcpServers: [
        ...this.request.mcpServers ?? [],
        structuredClone(mcpServer)
      ]
    };
    return this;
  }
  /**
   * Starts the session and returns an `ActiveSession` for prompting and reading
   * updates.
   *
   * Call `dispose()` on the returned session when you no longer need update
   * routing, or use `withSession(...)` to scope disposal automatically.
   */
  async start(options) {
    return this.cx[startActiveSession2](this.toRequest(), options);
  }
  /**
   * Starts the session, runs `op`, and disposes the active-session update
   * routing when `op` finishes or throws.
   */
  async withSession(op) {
    const session = await this.start();
    try {
      return await op(session);
    } finally {
      session.dispose();
    }
  }
};
var ActiveSession2 = class _ActiveSession {
  cx;
  sessionResponse;
  updates;
  registrations;
  currentConfigOptions;
  latestBackground;
  cancellableToolCalls = /* @__PURE__ */ new Set();
  cancellableTerminals = /* @__PURE__ */ new Set();
  constructor(cx, sessionResponse, updates, registrations) {
    this.cx = cx;
    this.sessionResponse = sessionResponse;
    this.updates = updates;
    this.registrations = registrations;
    this.currentConfigOptions = sessionResponse.configOptions ?? void 0;
  }
  /** @internal */
  static create(cx, sessionResponse, updates, registrations) {
    return new _ActiveSession(cx, sessionResponse, updates, registrations);
  }
  /**
   * Session ID returned by `session/new`.
   */
  get sessionId() {
    return this.sessionResponse.sessionId;
  }
  /**
   * Current configuration options for this session, if the agent provided any.
   *
   * Starts with the `configOptions` from `session/new`. It is replaced with the
   * full list from each `config_option_update` routed to this session (applied
   * when the notification arrives, before it is read with `nextUpdate()`) and
   * from each `setConfigOption(...)` response. Updates stop after `dispose()`.
   * `newSessionResponse.configOptions` keeps the original `session/new` value.
   */
  get configOptions() {
    return this.currentConfigOptions;
  }
  /**
   * Metadata returned when the session was created.
   */
  get meta() {
    return this.sessionResponse._meta;
  }
  /**
   * The `background` list from the latest `state_update` routed to this
   * session, or `undefined` while background work is not reported.
   *
   * Each `state_update` replaces it, applied when the notification arrives,
   * before it is read with `nextUpdate()`. `[]` means no background work is
   * running. A snapshot that omits the list, carries `null` or a malformed
   * list, or reports a state this SDK does not know resets it to `undefined`:
   * background work is unknown until a list arrives, and nothing should be
   * treated as abandoned. Updates stop after `dispose()`.
   */
  get background() {
    return this.latestBackground;
  }
  /**
   * Whether `request` is for work in the latest `background` list of this
   * session. For a request of this session, that is a listed tool call (by
   * the subject's `toolCall.toolCallId`, or a command subject's `toolCallId`)
   * or a listed terminal (by a command subject's `terminalId`). A request of
   * another session is for listed work when that session is a listed
   * `subagent`: tool call and terminal IDs are scoped to the session that
   * reports them, so its subject is not compared with this session's items.
   *
   * `session/cancel` does not cover listed work, so permission requests for
   * it stay open. For the cancelled foreground work, the Agent stops waiting
   * on its permission requests and cancels them with `$/cancel_request`, and
   * the Client dismisses each cancelled request and answers it with the
   * `cancelled` outcome. A Client may also answer a request with `cancelled`
   * right after sending `session/cancel`, without waiting for
   * `$/cancel_request`, but only when it knows the request belongs to the
   * cancelled work. A `false` result alone does not establish that: it is
   * also returned for requests without a `subject`, custom subjects, a
   * request of a child session that is not listed, such as a listed child's
   * own child, and any request while `background` is not reported. On
   * `session/close`, the Agent
   * cancels every pending permission request in the session with
   * `$/cancel_request`. When an Agent sends a permission request with
   * `cancellationSignal` and `stopWaitingOnCancel: true`, aborting the signal
   * sends `$/cancel_request` and stops waiting for the answer.
   */
  isForBackgroundWork(request) {
    const background = this.latestBackground;
    if (!background) {
      return false;
    }
    if (request.sessionId !== this.sessionId) {
      return background.some((work) => BackgroundWork.isSubagent(work) && work.sessionId === request.sessionId);
    }
    const subject = request.subject;
    if (!subject) {
      return false;
    }
    let toolCallId;
    let terminalId;
    if (RequestPermissionSubject.isToolCall(subject)) {
      toolCallId = subject.toolCall.toolCallId;
    } else if (RequestPermissionSubject.isCommand(subject)) {
      toolCallId = subject.toolCallId;
      terminalId = subject.terminalId;
    }
    return background.some((work) => toolCallId != null && BackgroundWork.isToolCall(work) && work.toolCallId === toolCallId || terminalId != null && BackgroundWork.isTerminal(work) && work.terminalId === terminalId);
  }
  /**
   * Whether the tool call currently advertises `capabilities.cancel`, from
   * the `tool_call_update` patches routed to this session.
   */
  canCancelToolCall(toolCallId) {
    return this.cancellableToolCalls.has(toolCallId);
  }
  /**
   * Whether the terminal currently advertises `capabilities.cancel`, from the
   * `terminal_update` patches routed to this session.
   */
  canCancelTerminal(terminalId) {
    return this.cancellableTerminals.has(terminalId);
  }
  /**
   * Cancels one tool call with `tool_call/cancel`.
   *
   * Rejects with a `TypeError`, without sending the request, unless the tool
   * call currently advertises `capabilities.cancel` (see
   * `canCancelToolCall`). The response means the Agent accepted the
   * cancellation, not that the work stopped. The Agent confirms it with a
   * `tool_call_update` to a final status.
   *
   * This only covers tool calls reported in this session. A subagent's tool
   * call is reported in its child session, so send
   * `methods.agent.toolCall.cancel` through `ClientContext.request` with the
   * child's `sessionId`. The tool call's own `capabilities.cancel` enables
   * that even when the child session doesn't advertise `cancel`.
   *
   * The Agent answers `-32602` once the tool call has a final status. This
   * includes a request sent again after the first one was accepted. The
   * `tool_call_update` with that status reports the outcome.
   */
  cancelToolCall(toolCallId, options) {
    if (!this.canCancelToolCall(toolCallId)) {
      return Promise.reject(new TypeError(`Tool call ${JSON.stringify(toolCallId)} does not advertise cancel`));
    }
    return this.cx.request(AGENT_METHODS2.tool_call_cancel, { sessionId: this.sessionId, toolCallId }, options);
  }
  /**
   * Stops a terminal's process with `terminal/cancel`.
   *
   * Rejects with a `TypeError`, without sending the request, unless the
   * terminal currently advertises `capabilities.cancel` (see
   * `canCancelTerminal`). The response means the Agent accepted the
   * cancellation, not that the process stopped. The Agent confirms it with a
   * `terminal_update` that sets `exitStatus`. The terminal is not released.
   *
   * This only covers terminals reported in this session. A subagent's
   * terminal is reported in its child session, so send
   * `methods.agent.terminal.cancel` through `ClientContext.request` with the
   * child's `sessionId`. The terminal's own `capabilities.cancel` enables
   * that even when the child session doesn't advertise `cancel`.
   *
   * The Agent answers `-32602` once the process has exited. This includes a
   * request sent again after the first one was accepted. The
   * `terminal_update` that sets `exitStatus` reports the outcome.
   */
  cancelTerminal(terminalId, options) {
    if (!this.canCancelTerminal(terminalId)) {
      return Promise.reject(new TypeError(`Terminal ${JSON.stringify(terminalId)} does not advertise cancel`));
    }
    return this.cx.request(AGENT_METHODS2.terminal_cancel, { sessionId: this.sessionId, terminalId }, options);
  }
  /**
   * Full response returned by `session/new`.
   */
  get newSessionResponse() {
    return this.sessionResponse;
  }
  /**
   * Sends a prompt to this session.
   *
   * Strings are converted to one text content block. A single content block is
   * wrapped in an array. A prompt must contain at least one block. The returned
   * promise resolves with the inserted user message's ID once the agent
   * inserts it into the ACP conversation, not when processing finishes.
   *
   * A prompt may be sent while the agent is working. The agent inserts it
   * right away or holds it and inserts it later, in the order received; the
   * promise stays pending until then. `session/cancel` and `session/close`
   * drop the prompts the agent has received but not inserted, and the agent
   * answers each with `-32800`. `session/cancel` does not affect a prompt
   * sent after it: the agent does not reject that prompt because a
   * cancellation is in progress, and starts its work only after it reported
   * `idle` with `stopReason: "cancelled"` for the cancelled work.
   * Aborting `options.cancellationSignal` sends `$/cancel_request` for the
   * prompt, which is best effort. An agent that honors it answers `-32800`
   * and does not insert the message. Otherwise the prompt is inserted and the
   * promise resolves with its `messageId`. An inserted prompt cannot be
   * withdrawn. Stop the work it started with `session/cancel`.
   *
   * If the response is lost, for example because the connection ended, the
   * session does not show whether the message was inserted. Pass
   * `options.idempotencyKey` to identify retries of the same submission:
   * while the agent recognizes the key, a retry resolves with the original
   * `messageId` and inserts no second message. A retry with a key the agent
   * has forgotten is a new submission. See {@link ActiveSessionPromptOptions}.
   *
   * Session updates remain independent of this request and have no fixed
   * order relative to its response; an idle `state_update` does not establish
   * that this message was processed. Rejection is reported only by this
   * promise, not by the session update queue. The agent reports the inserted
   * message with a `user_message` update that carries the same `messageId`.
   * The agent owns that message, so its content can differ from the prompt
   * you sent.
   */
  prompt(prompt2, options) {
    const blocks = this.promptBlocks(prompt2);
    if (blocks.length === 0) {
      return Promise.reject(new TypeError("A prompt must contain at least one content block"));
    }
    const { idempotencyKey, ...requestOptions } = options ?? {};
    return this.cx.request(AGENT_METHODS2.session_prompt, {
      sessionId: this.sessionId,
      prompt: blocks,
      ...idempotencyKey === void 0 ? {} : { idempotencyKey }
    }, requestOptions);
  }
  /**
   * Sets a configuration option for this session with
   * `session/set_config_option`.
   *
   * The response carries the agent's complete `configOptions` list, which
   * replaces `configOptions` on this session. For example,
   * `session.setConfigOption({ configId: "model", type: "id", value: "fast" })`.
   */
  async setConfigOption(request, options) {
    const response = await this.cx.request(AGENT_METHODS2.session_set_config_option, { ...request, sessionId: this.sessionId }, options);
    this.currentConfigOptions = response.configOptions;
    return response;
  }
  /**
   * Reads the next update or stop message for this session.
   *
   * Idle updates are always returned as `stop` messages, whether or not a prompt
   * is pending. Queued updates are consumed in arrival order. An abort signal
   * cancels this read without cancelling session work or discarding updates.
   */
  nextUpdate(signal) {
    return this.updates.next(signal);
  }
  /**
   * Collects agent text from the session queue until the next idle update.
   *
   * This consumes the same queue as `nextUpdate()`, including already queued
   * updates. It does not associate output or idle with any submitted prompt,
   * skip updates when a prompt is sent, or wait for a prompt to be inserted.
   * Use one reader at a time to avoid splitting the session's updates.
   * An abort signal cancels the read without cancelling session work.
   *
   * Full `agent_message` updates replace content for their `messageId`, while
   * `agent_message_chunk` updates append to it. Non-text content and other
   * update types are ignored; use `nextUpdate()` when you need them.
   */
  async readTextUntilIdle(signal) {
    const messageOrder = [];
    const messageContent = /* @__PURE__ */ new Map();
    const ensureMessage = (messageId2) => {
      let content = messageContent.get(messageId2);
      if (!content) {
        content = [];
        messageOrder.push(messageId2);
        messageContent.set(messageId2, content);
      }
      return content;
    };
    for (; ; ) {
      const message = await this.nextUpdate(signal);
      if (message.kind === "stop") {
        return messageOrder.flatMap((messageId2) => messageContent.get(messageId2) ?? []).filter(ContentBlock.isText).map((content) => content.text).join("");
      }
      const { update } = message;
      if (SessionUpdate.isAgentMessage(update)) {
        ensureMessage(update.messageId);
        if (update.content !== void 0) {
          messageContent.set(update.messageId, update.content ?? []);
        }
      } else if (SessionUpdate.isAgentMessageChunk(update)) {
        ensureMessage(update.messageId).push(update.content);
      }
    }
  }
  /** @internal */
  [routeActiveSessionUpdate](message) {
    const { update } = message;
    if (SessionUpdate.isConfigOptionUpdate(update)) {
      this.currentConfigOptions = update.configOptions;
    } else if (SessionUpdate.isStateUpdate(update)) {
      this.latestBackground = !StateUpdate.isCustom(update) && Array.isArray(update.background) ? update.background : void 0;
    } else if (SessionUpdate.isToolCallUpdate(update)) {
      applyCancelCapability(this.cancellableToolCalls, update.toolCallId, update.capabilities);
    } else if (SessionUpdate.isTerminalUpdate(update)) {
      applyCancelCapability(this.cancellableTerminals, update.terminalId, update.capabilities);
    }
    this.updates.enqueue(message);
  }
  /**
   * Stops routing updates to this active-session helper.
   *
   * This does not close the ACP session on the agent. Use `ClientContext`
   * session lifecycle methods when the protocol session itself should be closed
   * or deleted.
   */
  dispose() {
    for (const registration of this.registrations.splice(0)) {
      registration.dispose();
    }
    this.updates.fail(new Error("Active session disposed"));
  }
  /**
   * Supports explicit resource management with `using`.
   */
  [Symbol.dispose]() {
    this.dispose();
  }
  promptBlocks(prompt2) {
    if (typeof prompt2 === "string") {
      return [{ type: "text", text: prompt2 }];
    }
    if (Array.isArray(prompt2)) {
      return prompt2;
    }
    return [prompt2];
  }
};
function received2(validator) {
  return validator;
}
function requestSpec2(method, params, response, serializeResponse) {
  return {
    method,
    // Match Rust's empty-payload handling without bypassing required fields.
    params: (value) => parseParams(params, value ?? {}),
    response,
    serializeResponse
  };
}
function notificationSpec2(method, params) {
  return { method, params };
}
function specsByMethod2(specs) {
  const byMethod = /* @__PURE__ */ Object.create(null);
  for (const spec of Object.values(specs)) {
    byMethod[spec.method] = spec;
  }
  return byMethod;
}
var agentRequestSpecs2 = {
  initialize: requestSpec2(AGENT_METHODS2.initialize, parseV2InitializeRequest, mapV2InitializeResponse, serializeV2InitializeResponse),
  loginAuth: requestSpec2(AGENT_METHODS2.auth_login, zLoginAuthRequest, zLoginAuthResponse, emptyObjectResponse2),
  unstable_listProviders: requestSpec2(AGENT_METHODS2.providers_list, zListProvidersRequest2, zListProvidersResponse2),
  unstable_setProvider: requestSpec2(AGENT_METHODS2.providers_set, zSetProviderRequest2, zSetProviderResponse2, emptyObjectResponse2),
  unstable_disableProvider: requestSpec2(AGENT_METHODS2.providers_disable, zDisableProviderRequest2, zDisableProviderResponse2, emptyObjectResponse2),
  newSession: requestSpec2(AGENT_METHODS2.session_new, received2(zNewSessionRequest2), received2(zNewSessionResponse2)),
  setSessionConfigOption: requestSpec2(AGENT_METHODS2.session_set_config_option, received2(zSetSessionConfigOptionRequest2), received2(zSetSessionConfigOptionResponse2)),
  prompt: requestSpec2(AGENT_METHODS2.session_prompt, received2(zPromptRequest2), received2(zPromptResponse2)),
  listSessions: requestSpec2(AGENT_METHODS2.session_list, zListSessionsRequest2, zListSessionsResponse2),
  deleteSession: requestSpec2(AGENT_METHODS2.session_delete, zDeleteSessionRequest2, zDeleteSessionResponse2, emptyObjectResponse2),
  unstable_forkSession: requestSpec2(AGENT_METHODS2.session_fork, received2(zForkSessionRequest2), received2(zForkSessionResponse2)),
  unstable_rewindSession: requestSpec2(AGENT_METHODS2.session_rewind, zRewindSessionRequest2, zRewindSessionResponse2, emptyObjectResponse2),
  unstable_archiveSession: requestSpec2(AGENT_METHODS2.session_archive, zArchiveSessionRequest2, zArchiveSessionResponse2, emptyObjectResponse2),
  unstable_unarchiveSession: requestSpec2(AGENT_METHODS2.session_unarchive, zUnarchiveSessionRequest2, zUnarchiveSessionResponse2, emptyObjectResponse2),
  unstable_sessionStatus: requestSpec2(AGENT_METHODS2.session_status, zSessionStatusRequest2, received2(zSessionStatusResponse2)),
  unstable_sessionOptions: requestSpec2(AGENT_METHODS2.session_options, zSessionOptionsRequest2, received2(zSessionOptionsResponse2)),
  setSessionTitle: requestSpec2(AGENT_METHODS2.session_set_title, zSetSessionTitleRequest2, zSetSessionTitleResponse2),
  resumeSession: requestSpec2(AGENT_METHODS2.session_resume, received2(zResumeSessionRequest2), received2(zResumeSessionResponse2)),
  closeSession: requestSpec2(AGENT_METHODS2.session_close, zCloseSessionRequest2, zCloseSessionResponse2, emptyObjectResponse2),
  cancelToolCall: requestSpec2(AGENT_METHODS2.tool_call_cancel, zCancelToolCallRequest, zCancelToolCallResponse, emptyObjectResponse2),
  cancelTerminal: requestSpec2(AGENT_METHODS2.terminal_cancel, zCancelTerminalRequest, zCancelTerminalResponse, emptyObjectResponse2),
  logoutAuth: requestSpec2(AGENT_METHODS2.auth_logout, zLogoutAuthRequest, zLogoutAuthResponse, emptyObjectResponse2),
  authStatus: requestSpec2(AGENT_METHODS2.auth_status, zAuthStatusRequest2, zAuthStatusResponse2),
  unstable_quotaStatus: requestSpec2(AGENT_METHODS2.quota_status, zQuotaStatusRequest2, zQuotaStatusResponse2)
};
var agentNotificationSpecs2 = {
  cancelSession: notificationSpec2(AGENT_METHODS2.session_cancel, zCancelSessionNotification),
  unstable_messageMcp: notificationSpec2(AGENT_METHODS2.mcp_message, zMessageMcpNotification2)
};
var clientRequestSpecs2 = {
  requestPermission: requestSpec2(CLIENT_METHODS2.session_request_permission, received2(zRequestPermissionRequest2), received2(zRequestPermissionResponse2)),
  unstable_messageMcp: requestSpec2(CLIENT_METHODS2.mcp_message, zMessageMcpRequest2, zMessageMcpResponse2),
  createElicitation: requestSpec2(CLIENT_METHODS2.elicitation_create, received2(zCreateElicitationRequest2), received2(zCreateElicitationResponse2))
};
var sessionUpdateParser2 = sharedParamsParser(received2(zUpdateSessionNotification));
var clientNotificationSpecs2 = {
  sessionUpdate: notificationSpec2(CLIENT_METHODS2.session_update, sessionUpdateParser2),
  completeElicitation: notificationSpec2(CLIENT_METHODS2.elicitation_complete, zCompleteElicitationNotification2),
  authStatusUpdate: notificationSpec2(CLIENT_METHODS2.auth_status_update, zAuthStatusUpdateNotification2),
  unstable_quotaStatusUpdate: notificationSpec2(CLIENT_METHODS2.quota_status_update, zQuotaStatusUpdateNotification2)
};
var agentRequestSpecsByMethod2 = specsByMethod2(agentRequestSpecs2);
var agentNotificationSpecsByMethod2 = specsByMethod2(agentNotificationSpecs2);
var clientRequestSpecsByMethod2 = specsByMethod2(clientRequestSpecs2);
var clientNotificationSpecsByMethod2 = specsByMethod2(clientNotificationSpecs2);
function agentRequestContext2(params, client3, signal, requestId, method) {
  return {
    method,
    params,
    requestId,
    signal,
    client: client3
  };
}
function agentNotificationContext2(params, client3, signal, method) {
  return {
    method,
    params,
    signal,
    client: client3
  };
}
function clientRequestContext2(params, agent2, signal, requestId, method) {
  return {
    method,
    params,
    requestId,
    signal,
    agent: agent2
  };
}
function clientNotificationContext2(params, agent2, signal, method) {
  return {
    method,
    params,
    signal,
    agent: agent2
  };
}
var SessionUpdateRouter2 = class {
  activeSessions = /* @__PURE__ */ new Map();
  handleMessage(message) {
    if (message.kind !== "notification" || message.method !== CLIENT_METHODS2.session_update) {
      return Handled.no(message);
    }
    const notification = sessionUpdateParser2.parseAndShare(message.params);
    const { update } = notification;
    const isIdle = SessionUpdate.isStateUpdate(update) && StateUpdate.isIdle(update);
    const activeSessions = this.activeSessions.get(notification.sessionId);
    if (activeSessions && activeSessions.size > 0) {
      for (const session of activeSessions) {
        if (isIdle) {
          session.enqueue({
            kind: "stop",
            notification,
            update,
            stopReason: update.stopReason
          });
        } else {
          session.enqueue({
            kind: "session_update",
            notification,
            update
          });
        }
      }
    }
    return Handled.no(message);
  }
  attach(response, updates) {
    const sessions = this.activeSessions.get(response.sessionId) ?? /* @__PURE__ */ new Set();
    sessions.add(updates);
    this.activeSessions.set(response.sessionId, sessions);
    return new HandlerRegistration(() => {
      sessions.delete(updates);
      if (sessions.size === 0) {
        this.activeSessions.delete(response.sessionId);
      }
    });
  }
};
var sessionUpdateRouters2 = /* @__PURE__ */ new WeakMap();
function sessionUpdateRouter2(cx) {
  let router = sessionUpdateRouters2.get(cx);
  if (!router) {
    router = new SessionUpdateRouter2();
    sessionUpdateRouters2.set(cx, router);
  }
  return router;
}
function runConnectHandlers2(connection, handlers2) {
  for (const handler of handlers2) {
    let result2;
    try {
      result2 = handler(connection);
    } catch (error2) {
      connection.close(error2);
      throw error2;
    }
    void Promise.resolve(result2).catch((error2) => {
      connection.close(error2);
    });
  }
}
var appBuilder2 = /* @__PURE__ */ Symbol("appBuilder");
var runAgentConnectHandlers2 = /* @__PURE__ */ Symbol("runAgentConnectHandlers");
var runClientConnectHandlers2 = /* @__PURE__ */ Symbol("runClientConnectHandlers");
function bridgeConnectionClose(source, peer) {
  void source.closed.then(async () => {
    if (initializationState(source.getContext()).status === "initialized") {
      await initializationState(peer.getContext()).initialized.catch(() => {
      });
    }
    peer.closeFromPeer(source.signal.reason);
  });
}
var AgentApp2 = class {
  builder = Connection.builder();
  connectHandlers = [];
  fallbackKinds = /* @__PURE__ */ new Set();
  hasInitializeHandler = false;
  constructor(options = {}) {
    this.builder.withHandler(agentInitializationGuard());
    if (options.name) {
      this.builder.name(options.name);
    }
  }
  /** @internal */
  [appBuilder2]() {
    this.assertInitializeHandler();
    return this.builder;
  }
  /** @internal */
  [runAgentConnectHandlers2](connection) {
    runConnectHandlers2(connection, this.connectHandlers);
  }
  connect(target, options = {}) {
    return this.connectConnection(target, options).connection;
  }
  /**
   * Connects this agent app to a stream or client app for the lifetime of `op`.
   *
   * The callback receives an `AgentContext` for calling client-side methods.
   * When `op` resolves or rejects, the connection is closed.
   */
  connectWith(target, op) {
    const { rawConnection, connection } = this.connectConnection(target);
    return rawConnection.runUntil(() => op(connection.client));
  }
  /**
   * Registers a handler that runs when this agent app opens a connection.
   *
   * Use this for connection-scoped work that needs to call client-side ACP
   * methods outside an inbound request handler, or to set up per-connection
   * state that the request handlers use. Requests and notifications sent
   * through `connection.client` wait until `initialize` has completed.
   *
   * Handlers are called synchronously in registration order and are not
   * awaited. A handler that throws or rejects closes the connection. When they
   * are called depends on who opens the connection:
   *
   * - `connect(...)` and `connectWith(...)` call them before the connection
   *   handles its first inbound message, and so does
   *   {@link AgentProtocolRouter.connect} when it routes to this app. Only the
   *   work a handler does before its first `await` is guaranteed to come first.
   * - The experimental `AcpServer` calls them after the client has completed
   *   `initialize`. Request handlers, including `initialize`, can run before
   *   them.
   */
  onConnect(handler) {
    this.connectHandlers.push(handler);
    return this;
  }
  onRequest(method, handlerOrParams, handler) {
    if (method === "*") {
      if (handler)
        throw new Error("Wildcard handlers receive raw params; omit the parser.");
      if (this.fallbackKinds.has("request"))
        throw new Error("A request fallback is already registered.");
      this.fallbackKinds.add("request");
      return this.request({ method }, handlerOrParams);
    }
    if (handler) {
      assertUnrecognizedV2Method(method, "request");
      return this.request({ method, params: handlerOrParams }, handler);
    }
    const spec = agentRequestSpecsByMethod2[method];
    if (!spec) {
      throw new Error(`Unknown ACP request method '${method}'. Pass a params parser for custom methods.`);
    }
    if (method === AGENT_METHODS2.initialize) {
      this.hasInitializeHandler = true;
    }
    return this.request(spec, handlerOrParams);
  }
  onNotification(method, handlerOrParams, handler) {
    if (method === "*") {
      if (handler)
        throw new Error("Wildcard handlers receive raw params; omit the parser.");
      if (this.fallbackKinds.has("notification"))
        throw new Error("A notification fallback is already registered.");
      this.fallbackKinds.add("notification");
      return this.notification({ method }, handlerOrParams);
    }
    if (handler) {
      assertUnrecognizedV2Method(method, "notification");
      return this.notification({ method, params: handlerOrParams }, handler);
    }
    const spec = agentNotificationSpecsByMethod2[method];
    if (!spec) {
      throw new Error(`Unknown ACP notification method '${method}'. Pass a params parser for custom methods.`);
    }
    return this.notification(spec, handlerOrParams);
  }
  request(spec, handler) {
    registerAppRequest(this.builder, spec, (params, cx, signal, requestId, method) => agentRequestContext2(params, AgentContext2.create(cx, requestId), signal, requestId, method), handler, spec.serializeResponse, spec.method === AGENT_METHODS2.initialize ? {
      beforeResponse: (_params, response, cx) => {
        initializationState(cx).complete(mapV2InitializeResponse(response));
      },
      onError: (cx) => initializationState(cx).failAttempt()
    } : void 0);
    return this;
  }
  notification(spec, handler) {
    registerAppNotification(this.builder, spec, (params, cx, signal, method) => agentNotificationContext2(params, AgentContext2.create(cx), signal, method), handler);
    return this;
  }
  connectConnection(target, options = {}) {
    this.assertInitializeHandler();
    if (isStream2(target)) {
      const state2 = this.openStreamConnection(target);
      if (!options.deferConnectHandlers) {
        this[runAgentConnectHandlers2](state2.connection);
      }
      return state2;
    }
    const [thisStream, peerStream] = memoryStreamPair2();
    const peerRawConnection = target[appBuilder2]().connect(peerStream);
    const peerConnection = clientConnection2(peerRawConnection);
    const state = this.openStreamConnection(thisStream);
    bridgeConnectionClose(state.rawConnection, peerRawConnection);
    bridgeConnectionClose(peerRawConnection, state.rawConnection);
    try {
      target[runClientConnectHandlers2](peerConnection);
      this[runAgentConnectHandlers2](state.connection);
    } catch (error2) {
      peerConnection.close(error2);
      state.connection.close(error2);
      throw error2;
    }
    return state;
  }
  openStreamConnection(stream) {
    const rawConnection = this.builder.connect(stream);
    return {
      rawConnection,
      connection: agentConnection2(rawConnection, this.connectHandlers)
    };
  }
  assertInitializeHandler() {
    if (!this.hasInitializeHandler) {
      throw new Error("AgentApp requires an initialize request handler before connecting");
    }
  }
};
function client2(options) {
  return new ClientApp2(options);
}
var ClientApp2 = class {
  builder = Connection.builder();
  connectHandlers = [];
  fallbackKinds = /* @__PURE__ */ new Set();
  constructor(options = {}) {
    if (options.name) {
      this.builder.name(options.name);
    }
    this.builder.withHandler(clientInitializationGuard());
    this.builder.withHandler({
      handleMessage: (message, cx) => sessionUpdateRouter2(cx).handleMessage(message),
      describe: () => "client-session-update-router"
    });
  }
  /** @internal */
  [appBuilder2]() {
    return this.builder;
  }
  /** @internal */
  [runClientConnectHandlers2](connection) {
    runConnectHandlers2(connection, this.connectHandlers);
  }
  connect(target) {
    return this.connectConnection(target).connection;
  }
  /**
   * Connects this client app to a stream or agent app for the lifetime of `op`.
   *
   * The callback receives a `ClientContext` for calling agent-side methods.
   * When `op` resolves or rejects, the connection is closed.
   */
  connectWith(target, op) {
    const { rawConnection, connection } = this.connectConnection(target);
    return rawConnection.runUntil(() => op(connection.agent));
  }
  /**
   * Registers a handler that runs when this client app opens a connection.
   *
   * Use this for connection-scoped work that needs to call agent-side ACP
   * methods outside an inbound request handler.
   */
  onConnect(handler) {
    this.connectHandlers.push(handler);
    return this;
  }
  onRequest(method, handlerOrParams, handler) {
    if (method === "*") {
      if (handler)
        throw new Error("Wildcard handlers receive raw params; omit the parser.");
      if (this.fallbackKinds.has("request"))
        throw new Error("A request fallback is already registered.");
      this.fallbackKinds.add("request");
      return this.request({ method }, handlerOrParams);
    }
    if (handler) {
      assertUnrecognizedV2Method(method, "request");
      return this.request({ method, params: handlerOrParams }, handler);
    }
    const spec = clientRequestSpecsByMethod2[method];
    if (!spec) {
      throw new Error(`Unknown ACP request method '${method}'. Pass a params parser for custom methods.`);
    }
    return this.request(spec, handlerOrParams);
  }
  onNotification(method, handlerOrParams, handler) {
    if (method === "*") {
      if (handler)
        throw new Error("Wildcard handlers receive raw params; omit the parser.");
      if (this.fallbackKinds.has("notification"))
        throw new Error("A notification fallback is already registered.");
      this.fallbackKinds.add("notification");
      return this.notification({ method }, handlerOrParams);
    }
    if (handler) {
      assertUnrecognizedV2Method(method, "notification");
      return this.notification({ method, params: handlerOrParams }, handler);
    }
    const spec = clientNotificationSpecsByMethod2[method];
    if (!spec) {
      throw new Error(`Unknown ACP notification method '${method}'. Pass a params parser for custom methods.`);
    }
    return this.notification(spec, handlerOrParams);
  }
  request(spec, handler) {
    registerAppRequest(this.builder, spec, (params, cx, signal, requestId, method) => clientRequestContext2(params, ClientContext2.create(cx, requestId), signal, requestId, method), handler, spec.serializeResponse);
    return this;
  }
  notification(spec, handler) {
    registerAppNotification(this.builder, spec, (params, cx, signal, method) => clientNotificationContext2(params, ClientContext2.create(cx), signal, method), handler);
    return this;
  }
  connectConnection(target) {
    if (isStream2(target)) {
      const state2 = this.openStreamConnection(target);
      this[runClientConnectHandlers2](state2.connection);
      return state2;
    }
    const [thisStream, peerStream] = memoryStreamPair2();
    const peerRawConnection = target[appBuilder2]().connect(peerStream);
    const peerConnection = agentConnection2(peerRawConnection);
    const state = this.openStreamConnection(thisStream);
    bridgeConnectionClose(state.rawConnection, peerRawConnection);
    bridgeConnectionClose(peerRawConnection, state.rawConnection);
    try {
      target[runAgentConnectHandlers2](peerConnection);
      this[runClientConnectHandlers2](state.connection);
    } catch (error2) {
      peerConnection.close(error2);
      state.connection.close(error2);
      throw error2;
    }
    return state;
  }
  openStreamConnection(stream) {
    const rawConnection = this.builder.connect(stream);
    return {
      rawConnection,
      connection: clientConnection2(rawConnection, this.connectHandlers)
    };
  }
};

// node_modules/.pnpm/@agentclientprotocol+sdk@2.15.0_zod@4.6.7/node_modules/@agentclientprotocol/sdk/dist/v2/methods.js
var methods2 = {
  agent: {
    initialize: AGENT_METHODS2.initialize,
    auth: {
      login: AGENT_METHODS2.auth_login,
      logout: AGENT_METHODS2.auth_logout,
      status: AGENT_METHODS2.auth_status
    },
    quota: {
      status: AGENT_METHODS2.quota_status
    },
    providers: {
      list: AGENT_METHODS2.providers_list,
      set: AGENT_METHODS2.providers_set,
      disable: AGENT_METHODS2.providers_disable
    },
    session: {
      new: AGENT_METHODS2.session_new,
      list: AGENT_METHODS2.session_list,
      delete: AGENT_METHODS2.session_delete,
      fork: AGENT_METHODS2.session_fork,
      rewind: AGENT_METHODS2.session_rewind,
      archive: AGENT_METHODS2.session_archive,
      unarchive: AGENT_METHODS2.session_unarchive,
      status: AGENT_METHODS2.session_status,
      options: AGENT_METHODS2.session_options,
      setTitle: AGENT_METHODS2.session_set_title,
      resume: AGENT_METHODS2.session_resume,
      close: AGENT_METHODS2.session_close,
      setConfigOption: AGENT_METHODS2.session_set_config_option,
      prompt: AGENT_METHODS2.session_prompt,
      cancel: AGENT_METHODS2.session_cancel
    },
    toolCall: {
      cancel: AGENT_METHODS2.tool_call_cancel
    },
    terminal: {
      cancel: AGENT_METHODS2.terminal_cancel
    },
    mcp: {
      message: AGENT_METHODS2.mcp_message
    }
  },
  client: {
    session: {
      requestPermission: CLIENT_METHODS2.session_request_permission,
      update: CLIENT_METHODS2.session_update
    },
    mcp: {
      message: CLIENT_METHODS2.mcp_message
    },
    elicitation: {
      create: CLIENT_METHODS2.elicitation_create,
      complete: CLIENT_METHODS2.elicitation_complete
    },
    auth: {
      statusUpdate: CLIENT_METHODS2.auth_status_update
    },
    quota: {
      statusUpdate: CLIENT_METHODS2.quota_status_update
    }
  },
  protocol: {
    cancelRequest: PROTOCOL_METHODS2.cancel_request
  }
};

// node_modules/.pnpm/@agentclientprotocol+sdk@2.15.0_zod@4.6.7/node_modules/@agentclientprotocol/sdk/dist/v2/acp.js
function ndJsonStream3(output, input, options) {
  return ndJsonStream(output, input, options);
}

// relay/src/client-v2-config.mts
var applyMode2 = async (link, tuned, mode) => {
  const { ctx, shell, id } = link;
  const option = tuned.configOptions.find((o) => o.category === "mode");
  if (option === void 0) return shell.fail(`the agent refused mode ${mode}: it offers no mode option`);
  const set = await ctx.request(methods2.agent.session.setConfigOption, { sessionId: id, configId: option.configId, type: "id", value: mode }).catch((error2) => shell.fail(`the agent refused mode ${mode}: ${shell.reason(error2)}`));
  tuned.configOptions = set.configOptions ?? tuned.configOptions;
};
var sendOption2 = async (link, tuned, wanted, body) => {
  if (tuned.configOptions.find((o) => o.configId === wanted.configId)?.currentValue === body.value) return;
  const set = await link.ctx.request(methods2.agent.session.setConfigOption, { sessionId: link.id, configId: wanted.configId, ...body }).catch((error2) => link.shell.fail(refusedOption(wanted, link.shell.reason(error2))));
  tuned.configOptions = set.configOptions ?? tuned.configOptions;
};
var setOption2 = async (link, tuned, wanted) => {
  const { configId, value, forModel } = wanted;
  const { fail: fail2 } = link.shell;
  if (typeof value !== "string") fail2(`${configId} must be a string`);
  const option = tuned.configOptions.find((o) => o.configId === configId);
  if (option === void 0) return fail2(noOption(configId, forModel));
  if (SessionConfigOption.isSelect(option)) checkSelect(fail2, wanted, option.options);
  if (SessionConfigOption.isBoolean(option) && value !== "true" && value !== "false")
    fail2(`the agent offers ${configId} true, false${forModel}, not ${String(value)}`);
  const body = SessionConfigOption.isBoolean(option) ? { type: "boolean", value: value === "true" } : { type: "id", value };
  await sendOption2(link, tuned, wanted, body);
};
var surfaceOf2 = (link, tuned, forModel) => ({
  fail: link.shell.fail,
  forModel,
  find: (configId) => {
    const option = tuned.configOptions.find((o) => o.configId === configId);
    return option && { reserved: isReserved(option.configId, option.category) };
  },
  settable: () => tuned.configOptions.filter((o) => !isReserved(o.configId, o.category)).map((o) => o.configId),
  warn: (title) => link.shell.out({ sessionId: link.id, update: { sessionUpdate: "notice", severity: "warning", title } }),
  set: (configId, value) => setOption2(link, tuned, { configId, value, forModel })
});
var configure2 = async (link, tuning, opened) => {
  const { modeId, options, extra } = tuning;
  const tuned = { configOptions: opened.configOptions ?? [] };
  if (modeId) await applyMode2(link, tuned, modeId);
  const model = env.RELAY_MODEL;
  if (model) await sendOption2(link, tuned, { configId: "model", value: model, forModel: "" }, { type: "id", value: model });
  const forModel = modelSuffix(tuned.configOptions.find((o) => o.configId === "model"));
  await tune(surfaceOf2(link, tuned, forModel), options, extra);
  if (modeId && Object.keys(options).length > 0) await applyMode2(link, tuned, modeId);
  return tuned.configOptions;
};

// relay/src/client-v2-state.mts
var newState = () => ({
  sessionId: void 0,
  sentPrompt: false,
  working: false,
  latest: void 0,
  inserted: /* @__PURE__ */ new Set(),
  insertedBeforeLatest: /* @__PURE__ */ new Set(),
  check: () => {
  },
  cancellable: { terminal: /* @__PURE__ */ new Set(), toolCall: /* @__PURE__ */ new Set() },
  inFlight: /* @__PURE__ */ new Set(),
  openQuestions: 0,
  spokeV1: void 0,
  interrupt: void 0,
  finishing: false,
  settling: false,
  finish: () => {
  },
  queue: [],
  images: false,
  refused: [],
  goneOn: 0,
  stopping: false,
  held: void 0
});
var MAX_GO_ONS = 3;
var goesOn = (st, stopReason) => stopReason === "cancelled" && st.refused.length > 0 && st.goneOn < MAX_GO_ONS && st.interrupt === void 0 && !st.stopping;
var heldBack = (st, notification) => {
  const { update } = notification;
  if (notification.sessionId !== st.sessionId || !st.working) return false;
  return SessionUpdate.isStateUpdate(update) && StateUpdate.isIdle(update) && goesOn(st, update.stopReason);
};
var cancelling = (st) => {
  for (const sent of st.inFlight) sent.cancelled = true;
  st.refused.length = 0;
};
var markVersion = (st, message) => {
  if (st.spokeV1 !== void 0 || !("result" in message)) return;
  const { result: result2 } = message;
  const version2 = result2?.protocolVersion;
  st.spokeV1 = typeof version2 === "number" && version2 < PROTOCOL_VERSION2 || result2?.info === void 0;
};
var watchedStream = (shell, st) => {
  const raw = ndJsonStream3(shell.output, shell.input);
  return {
    writable: raw.writable,
    readable: raw.readable.pipeThrough(
      new TransformStream({
        transform(message, controller) {
          markVersion(st, message);
          controller.enqueue(message);
        }
      })
    )
  };
};
var trackUserMessage = (st, update) => {
  if (!(SessionUpdate.isUserMessage(update) || SessionUpdate.isUserMessageChunk(update))) return;
  if (st.inserted.has(update.messageId)) return;
  st.inserted.add(update.messageId);
  st.latest = void 0;
};
var trackToolCall = (shell, sessionId, update) => {
  if (SessionUpdate.isToolCallUpdate(update)) shell.rememberToolCall(sessionId, update);
};
var trackCancel = (ids, id, capabilities) => {
  if (capabilities?.cancel) ids.add(id);
  else ids.delete(id);
};
var trackCancellable = (st, update) => {
  if (SessionUpdate.isTerminalUpdate(update) && update.capabilities !== void 0)
    trackCancel(st.cancellable.terminal, update.terminalId, update.capabilities);
  if (SessionUpdate.isToolCallUpdate(update) && update.capabilities !== void 0)
    trackCancel(st.cancellable.toolCall, update.toolCallId, update.capabilities);
};
var trackState = (st, update) => {
  if (!SessionUpdate.isStateUpdate(update)) return;
  if (StateUpdate.isRunning(update) || StateUpdate.isRequiresAction(update)) {
    st.working = true;
    st.latest = void 0;
  } else if (StateUpdate.isIdle(update) && st.working) {
    st.working = false;
    st.latest = update;
    st.insertedBeforeLatest = new Set(st.inserted);
    st.check();
  }
};
var startsTurn = (st, notification) => {
  const { update } = notification;
  return notification.sessionId === st.sessionId && SessionUpdate.isStateUpdate(update) && (StateUpdate.isRunning(update) || StateUpdate.isRequiresAction(update));
};
var releaseHeld = (shell, st) => {
  if (st.held === void 0) return;
  shell.out(st.held);
  st.held = void 0;
};
var onUpdate2 = (shell, st, notification) => {
  const line = st.sentPrompt ? { ...notification, update: shell.savedUpdate(notification.update) } : notification;
  if (startsTurn(st, notification)) releaseHeld(shell, st);
  if (heldBack(st, notification)) st.held = line;
  else shell.out(line);
  if (notification.sessionId !== st.sessionId) return;
  trackUserMessage(st, notification.update);
  trackToolCall(shell, notification.sessionId, notification.update);
  trackCancellable(st, notification.update);
  trackState(st, notification.update);
};

// relay/src/client-v2-turns.mts
var REQUEST_CANCELLED = -32800;
var failedPrompt2 = (link, error2) => {
  const message = link.shell.reason(error2);
  link.shell.out({
    sessionId: link.id,
    update: { sessionUpdate: "state_update", state: "idle", stopReason: "error", error: { code: rpcCode(error2), message } }
  });
  return link.shell.end(message);
};
var send = (link, text, steered = true) => {
  const { ctx, shell, st, id } = link;
  releaseHeld(shell, st);
  if (steered) shell.out({ relay: "steered" });
  st.refused.length = 0;
  st.sentPrompt = true;
  st.latest = void 0;
  const sent = { cancelled: false };
  st.inFlight.add(sent);
  ctx.request(methods2.agent.session.prompt, {
    sessionId: id,
    prompt: [{ type: "text", text }, ...st.images ? shell.attached(text) : []]
  }).then(
    ({ messageId: messageId2 }) => {
      st.inFlight.delete(sent);
      if (!st.insertedBeforeLatest.has(messageId2)) st.latest = void 0;
      st.check();
    },
    (error2) => {
      st.inFlight.delete(sent);
      if (!sent.cancelled || codeOf(error2) !== REQUEST_CANCELLED) return failedPrompt2(link, error2);
      st.check();
    }
  );
};
var cancelsOf = (link, idle) => {
  const { ctx, st, id } = link;
  return (idle.background ?? []).flatMap((work) => {
    if (BackgroundWork.isTerminal(work) && st.cancellable.terminal.has(work.terminalId))
      return [ctx.request(methods2.agent.terminal.cancel, { sessionId: id, terminalId: work.terminalId })];
    if (BackgroundWork.isToolCall(work) && st.cancellable.toolCall.has(work.toolCallId))
      return [ctx.request(methods2.agent.toolCall.cancel, { sessionId: id, toolCallId: work.toolCallId })];
    return [];
  });
};
var interruptThenSend = (link, idle) => {
  const { st } = link;
  if (st.settling) return;
  st.settling = true;
  const cancels = cancelsOf(link, idle);
  void Promise.race([Promise.allSettled(cancels), setTimeout2(2e3)]).then(() => {
    st.settling = false;
    const text = st.interrupt;
    st.interrupt = void 0;
    if (text === void 0) return;
    link.shell.out({ relay: "interrupted" });
    send(link, text);
  });
};
var goOn = (refused2) => [
  `Your request to go past your sandbox was refused: ${refused2.join("; ")}.`,
  "No one can approve such a request in this run, so each one is refused and ends your turn.",
  "Do not ask for it again. Go on with the task within your sandbox, and give your full final answer; if the task needs what was refused, say so in that answer."
].join(" ");
var checkSettled = (link) => {
  const { st } = link;
  if (st.latest === void 0 || st.inFlight.size > 0 || st.openQuestions > 0) return;
  if (st.interrupt === void 0 && st.queue.length === 0 && goesOn(st, st.latest.stopReason)) st.held = void 0;
  else releaseHeld(link.shell, st);
  if (st.interrupt !== void 0) {
    interruptThenSend(link, st.latest);
    return;
  }
  const next = st.queue.shift();
  if (next !== void 0) {
    send(link, next);
    return;
  }
  if (goesOn(st, st.latest.stopReason)) {
    st.goneOn += 1;
    send(link, goOn(st.refused), false);
    return;
  }
  const last = st.latest;
  st.check = () => {
  };
  st.finishing = true;
  st.finish(last);
};
var listenForInbox2 = (link) => {
  const { ctx, st, id } = link;
  link.shell.listen({
    steer: (text) => {
      if (st.finishing) return;
      if (st.interrupt === void 0) send(link, text);
      else st.queue.push(text);
    },
    interrupt: (text) => {
      if (st.finishing) return;
      st.interrupt = st.interrupt === void 0 ? text : `${st.interrupt}

${text}`;
      cancelling(st);
      void ctx.notify(methods2.agent.session.cancel, { sessionId: id });
    }
  });
};

// relay/src/client-v2.mts
var V1_MISMATCH = "this harness answered ACP v1, but via expected v2";
var pluginVersion = () => {
  try {
    const { version: version2 } = JSON.parse(readFileSync(new URL("../.claude-plugin/plugin.json", import.meta.url), "utf8"));
    return typeof version2 === "string" ? version2 : "unknown";
  } catch {
    return "unknown";
  }
};
var asked = (request) => {
  const subject = request.subject;
  if (subject && RequestPermissionSubject.isToolCall(subject))
    return { ...subject.toolCall, sessionId: request.sessionId, title: subject.toolCall.title ?? null, fallbackTitle: request.title };
  if (subject && RequestPermissionSubject.isCommand(subject))
    return { sessionId: request.sessionId, title: request.title, kind: "execute", rawInput: { command: subject.command } };
  return { sessionId: request.sessionId, title: request.title };
};
var announce2 = async (link, resume, session) => {
  const { ctx, shell, id } = link;
  shell.out({ relay: "session", sessionId: id, cwd: shell.cwd });
  const title = env.RELAY_TITLE?.trim();
  if (!resume && title && session.offered?.title)
    await ctx.request(methods2.agent.session.setTitle, { sessionId: id, title }).catch(() => {
    });
  const model = currentModel(session.configOptions.find((o) => o.configId === "model"));
  if (model !== void 0) shell.out({ relay: "model", name: model });
};
var initialize = (ctx, shell, st) => ctx.request(methods2.agent.initialize, {
  protocolVersion: PROTOCOL_VERSION2,
  info: { name: "via", version: pluginVersion() },
  capabilities: { elicitation: { form: {}, url: {} } }
}).catch((error2) => {
  if (st.spokeV1) return shell.fail(V1_MISMATCH);
  throw error2;
});
var forgetV2 = (ctx, shell, offered) => {
  const sessionId = shell.forget;
  return forgetSession(
    shell,
    sessionId,
    offered,
    (how) => ctx.request(how === "archived" ? methods2.agent.session.archive : methods2.agent.session.delete, { sessionId })
  );
};
var drive2 = async (ctx, shell, st) => {
  const { cwd: cwd2 } = shell;
  const init = await initialize(ctx, shell, st);
  const offered = init.capabilities?.session;
  if (shell.forget) {
    await forgetV2(ctx, shell, offered);
    return void 0;
  }
  if (shell.quota) {
    if (init.capabilities?.quota == null) return shell.fail(NO_QUOTA);
    await reportQuota(
      shell,
      () => ctx.request(methods2.agent.quota.status, {}),
      () => ctx.request(methods2.agent.session.new, { cwd: cwd2, mcpServers: [] })
    );
    return void 0;
  }
  const resume = env.RELAY_SESSION;
  st.sessionId = resume;
  const opened = await openSession(
    shell,
    resume,
    (sessionId) => ctx.request(methods2.agent.session.resume, { sessionId, cwd: cwd2, mcpServers: [] }),
    () => ctx.request(methods2.agent.session.new, { cwd: cwd2, mcpServers: [] })
  );
  const id = resume ?? opened.sessionId;
  st.sessionId = id;
  shell.onCancel(async () => {
    st.stopping = true;
    releaseHeld(shell, st);
    cancelling(st);
    await ctx.notify(methods2.agent.session.cancel, { sessionId: id });
    await setTimeout2(500);
  });
  const closing = {
    run: () => closeOutcome(offered ? () => ctx.request(methods2.agent.session.close, { sessionId: id }) : void 0)
  };
  shell.onClose(() => closing.run(), id);
  const link = { ctx, shell, st, id };
  const configOptions = await configure2(link, readTuning(shell), opened);
  await announce2(link, resume, { offered, configOptions });
  st.images = offered?.prompt?.image != null;
  const finished = new Promise((resolve) => {
    st.finish = resolve;
  });
  st.check = () => checkSettled(link);
  send(link, shell.prompt);
  listenForInbox2(link);
  const last = await finished;
  const outcome = closing.run();
  const winner = await Promise.race([outcome, setTimeout2(2e3).then(() => "timeout")]);
  closing.run = () => winner === "timeout" ? Promise.resolve("timeout") : outcome;
  return last;
};
var deliveredAsync = (meta2) => {
  const codex = meta2?.codex;
  return typeof codex === "object" && codex !== null && "delivery" in codex && codex.delivery === "async";
};
var canStartTurn = (st, request) => "sessionId" in request && request.sessionId === st.sessionId && deliveredAsync(request._meta);
var elicitOpen = async (shell, st, request, signal) => {
  const reply = shell.elicit(request, signal);
  if (!canStartTurn(st, request)) return reply;
  st.openQuestions += 1;
  try {
    const answered = await reply;
    if (answered.action === "accept") st.latest = void 0;
    return answered;
  } finally {
    st.openQuestions -= 1;
    setImmediate(() => st.check());
  }
};
var askPermission = async (shell, st, request) => {
  const call = asked(request);
  const picked = await shell.ask(call, request.options);
  const chosen = picked.outcome.outcome === "selected" ? picked.outcome.optionId : void 0;
  const allowed = request.options.some((option) => option.optionId === chosen && option.kind.startsWith("allow"));
  if (shell.refusesAsks && !allowed && request.sessionId === st.sessionId)
    st.refused.push(call.title || call.fallbackTitle || "a permission request");
  return picked;
};
var connectV2 = async (shell) => {
  const st = newState();
  const ended = await client2({ name: "via" }).onRequest(methods2.client.session.requestPermission, (ctx) => askPermission(shell, st, ctx.params)).onRequest(methods2.client.elicitation.create, (ctx) => elicitOpen(shell, st, ctx.params, ctx.signal)).onNotification(methods2.client.session.update, (ctx) => onUpdate2(shell, st, ctx.params)).connectWith(watchedStream(shell, st), (ctx) => drive2(ctx, shell, st));
  const stopReason = ended?.stopReason ?? null;
  return { stopReason: typeof stopReason === "string" ? stopReason : null, failed: stopReason === "error" };
};

// relay/src/images.mts
import { closeSync, constants, fstatSync, openSync, readFileSync as readFileSync2, realpathSync } from "node:fs";
var IMAGE_TYPES = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp"
};
var realOrNone = (path3) => {
  try {
    return realpathSync(path3);
  } catch {
    return void 0;
  }
};
var IMAGE_ROOTS = [process.cwd(), `/tmp/claude-${process.getuid?.() ?? ""}`].flatMap((root) => realOrNone(root) ?? []);
var MAGIC = {
  "image/png": (b) => b.subarray(0, 4).equals(Buffer.from([137, 80, 78, 71])),
  "image/jpeg": (b) => b.subarray(0, 3).equals(Buffer.from([255, 216, 255])),
  "image/gif": (b) => b.subarray(0, 4).toString("latin1") === "GIF8",
  "image/webp": (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP"
};
var attached = (text) => {
  const paths = new Set([...text.matchAll(/(?:^|[\s'"`(<])(\/[^\s'"`<>()]+\.(?:png|jpe?g|gif|webp))\b/gi)].map((m) => m[1]));
  const blocks = [];
  for (const path3 of paths) {
    if (blocks.length >= 4) break;
    const mimeType = IMAGE_TYPES[path3.split(".").pop()?.toLowerCase() ?? ""];
    const real = realOrNone(path3);
    if (!mimeType || !real || !IMAGE_ROOTS.some((root) => real.startsWith(`${root}/`))) continue;
    const bytes = readThroughOneOpenNoLinkNoPipe(real, 5 * 1024 * 1024);
    if (bytes && MAGIC[mimeType]?.(bytes)) blocks.push({ type: "image", mimeType, data: bytes.toString("base64") });
  }
  return blocks;
};
var OPEN_NO_LINK_NO_PIPE = constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW;
function readThroughOneOpenNoLinkNoPipe(path3, maxBytes) {
  let fd;
  try {
    fd = openSync(path3, OPEN_NO_LINK_NO_PIPE);
    const stat = fstatSync(fd);
    return stat.isFile() && stat.size <= maxBytes ? readFileSync2(fd) : void 0;
  } catch {
    return void 0;
  } finally {
    if (fd !== void 0) closeSync(fd);
  }
}

// relay/src/inbox-line.mts
var REPLY = discriminatedUnion("action", [
  object({ action: literal("accept"), content: record(string2(), unknown()).catch({}) }),
  object({ action: literal("decline") }),
  object({ action: literal("cancel") })
]).catch({ action: "cancel" });
var INBOX = union([
  string2(),
  object({ question: string2(), answer: REPLY }),
  object({ answer: string2(), optionId: string2().nullable().default(null) }),
  object({ interrupt: string2() }),
  object({ stop: literal(true) })
]);
var inboxLine = (text) => {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return { skipped: "not JSON" };
  }
  const parsed = INBOX.safeParse(value);
  return parsed.success ? { line: parsed.data } : { skipped: "not a steer, an interrupt, an answer or a stop" };
};
var requestLine = (text) => {
  try {
    const parsed = string2().safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : void 0;
  } catch {
    return void 0;
  }
};

// relay/src/saved.mts
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
var EXTENSIONS = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "audio/wav": "wav",
  "audio/mpeg": "mp3",
  "audio/ogg": "ogg",
  "application/pdf": "pdf"
};
var writeSaved = (saver2, files2, wrote) => {
  const path3 = join(files2, `${saver2.run}-${++saver2.count}.${EXTENSIONS[wrote.mimeType ?? ""] ?? "bin"}`);
  try {
    mkdirSync(files2, { recursive: true, mode: 448 });
    writeFileSync(path3, wrote.data, { mode: 384 });
    return { saved: path3, size: wrote.data.length };
  } catch (error2) {
    return { notSaved: saver2.reason(error2), size: wrote.data.length };
  }
};
var saved = (saver2, block) => {
  const media = ContentBlock.isImage(block) || ContentBlock.isAudio(block) ? block : void 0;
  const resource = ContentBlock.isResource(block) && "blob" in block.resource ? { ...block, resource: block.resource } : void 0;
  const bytes = media?.data ?? resource?.resource.blob ?? "";
  if (!saver2.files || !bytes) return block;
  const mimeType = media?.mimeType ?? resource?.resource.mimeType;
  const relay = writeSaved(saver2, saver2.files, { data: Buffer.from(bytes, "base64"), mimeType });
  if (resource) return { ...resource, resource: { ...resource.resource, blob: "" }, _meta: { ...resource._meta, relay } };
  return media ? { ...media, data: "", _meta: { ...media._meta, relay } } : block;
};
var savedToolCall = (saver2, update) => update.content ? { ...update, content: update.content.map((c) => ToolCallContent.isContent(c) ? { ...c, content: saved(saver2, c.content) } : c) } : update;
var savedUpdate = (saver2, update) => {
  if (SessionUpdate.isAgentMessageChunk(update) || SessionUpdate.isAgentThoughtChunk(update) || SessionUpdate.isUserMessageChunk(update) || SessionUpdate.isSessionMessageChunk(update))
    return { ...update, content: saved(saver2, update.content) };
  if (SessionUpdate.isToolCallUpdate(update)) return savedToolCall(saver2, update);
  if (SessionUpdate.isToolCallContentChunk(update))
    return ToolCallContent.isContent(update.content) ? { ...update, content: { ...update.content, content: saved(saver2, update.content.content) } } : update;
  if (SessionUpdate.isSessionMessage(update) || SessionUpdate.isUserMessage(update) || SessionUpdate.isAgentMessage(update) || SessionUpdate.isAgentThought(update))
    return update.content ? { ...update, content: update.content.map((c) => saved(saver2, c)) } : update;
  return update;
};

// relay/src/stdin.mts
import { createInterface } from "node:readline";
var stdinLines = () => {
  const reader = createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY });
  const waiting = [];
  let started2 = false;
  let later = 0;
  let take;
  let first = () => {
  };
  const request = new Promise((resolve) => {
    first = resolve;
  });
  reader.on("line", (raw) => {
    if (!started2) {
      started2 = true;
      first(raw);
    } else if (take === void 0) waiting.push(raw);
    else take(raw, ++later);
  });
  reader.on("close", () => first(void 0));
  return {
    request,
    each: (next) => {
      take = next;
      for (const raw of waiting.splice(0)) next(raw, ++later);
    }
  };
};

// relay/src/tool-calls.mts
var FINISHED = /* @__PURE__ */ new Set(["completed", "failed", "cancelled"]);
var toolCallMemory = () => {
  const calls = /* @__PURE__ */ new Map();
  const keyOf = (sessionId, toolCallId) => `${sessionId}
${toolCallId}`;
  const known = (sessionId, toolCallId) => toolCallId === void 0 ? void 0 : calls.get(keyOf(sessionId, toolCallId));
  const remember = (sessionId, call) => {
    const key = keyOf(sessionId, call.toolCallId);
    if (call.status && FINISHED.has(call.status)) {
      calls.delete(key);
      return;
    }
    const prior = calls.get(key);
    calls.set(key, {
      toolCallId: call.toolCallId,
      title: call.title || prior?.title,
      kind: call.kind || prior?.kind,
      rawInput: call.rawInput ?? prior?.rawInput
    });
  };
  return { remember, known };
};

// relay/src/relay.mts
var tracePath = env.RELAY_TRACE;
if (tracePath) {
  try {
    mkdirSync2(dirname(tracePath), { recursive: true, mode: 448 });
  } catch {
  }
}
var trace = (kind, data) => {
  if (!tracePath) return;
  try {
    appendFileSync(tracePath, `${JSON.stringify({ t: (/* @__PURE__ */ new Date()).toISOString(), kind, data })}
`, { mode: 384 });
  } catch {
  }
};
var out = (event) => {
  trace("out", event);
  process.stdout.write(`${JSON.stringify(event)}
`);
};
var started;
var exitedOf = (child) => child.exitCode !== null || child.signalCode !== null;
var end = (message) => {
  process.stderr.write(`acp relay: ${message}
`);
  if (started?.pid !== void 0) platform.killTree(started.pid, exitedOf(started));
  process.exit(1);
};
var fail = (message) => {
  out({ relay: "error", message });
  return end(message);
};
var reason = (error2) => {
  const { message, data } = error2 ?? {};
  const said = String(message ?? error2);
  const record2 = typeof data === "object" && data !== null ? data : void 0;
  const words = typeof data === "string" ? data : typeof record2?.details === "string" ? record2.details : typeof record2?.message === "string" ? record2.message : "";
  const cause = words.length > 500 ? `${words.slice(0, 500)}\u2026` : words;
  return cause && !said.includes(cause) ? `${said}: ${cause}` : said;
};
var dash = process.argv.indexOf("--");
var [bin, ...args] = dash < 0 ? [] : process.argv.slice(dash + 1);
if (bin === void 0) fail("usage: relay.mjs -- <agent command...>");
var policy = env.RELAY_POLICY ?? "deny";
if (!["allow", "deny", "ask"].includes(policy)) fail(`RELAY_POLICY must be allow, deny or ask, not ${policy}`);
var cwd = process.cwd();
var forget = env.RELAY_DELETE;
var quota = env.RELAY_QUOTA;
if (quota !== void 0 && quota !== "1" && quota !== "session") fail(`RELAY_QUOTA must be 1 or session, not ${quota}`);
var stdin = forget || quota ? void 0 : stdinLines();
var requested = stdin === void 0 ? "" : requestLine(await stdin.request ?? "");
var prompt = requested ?? fail("stdin must start with the request, one JSON string on its own line");
trace("prompt", prompt);
var agent = (() => {
  try {
    return platform.spawnHarness(bin, args);
  } catch (error2) {
    return fail(`could not start ${bin}: ${reason(error2)}`);
  }
})();
started = agent;
agent.on("error", (error2) => fail(`could not start ${bin}: ${error2.message}`));
var cancel = async () => {
};
var close = async () => "unoffered";
var closeSessionId;
var stop = async (code, warn = false) => {
  agent.removeAllListeners("exit");
  let closed;
  let timedOut = false;
  const ended = async () => {
    await cancel();
    closed = await close();
  };
  await Promise.race([
    ended(),
    new Promise(
      (resolve) => setTimeout(() => {
        timedOut = true;
        resolve(void 0);
      }, 2e3)
    )
  ]);
  if (warn) warnClose(out, closeSessionId, closed, timedOut);
  const listed = warn && agent.pid !== void 0 ? descendants(agent.pid) : [];
  if (agent.pid !== void 0) platform.killTree(agent.pid, exitedOf(agent));
  if (warn) await warnSurvivor(out, closeSessionId, agent.pid, listed);
  if (warn) await flushStdout();
  process.exit(code);
};
process.on("SIGTERM", () => void stop(0));
process.on("SIGINT", () => void stop(0));
agent.on("exit", (code) => {
  out({ relay: "agent_exit", code });
  process.exit(code ?? 1);
});
var RUN = `${process.pid}-${Date.now().toString(36)}`;
var toolCalls = toolCallMemory();
var asked2 = /* @__PURE__ */ new Map();
var asks = 0;
var questions = /* @__PURE__ */ new Map();
var CANCEL = { action: "cancel" };
var files = env.RELAY_FILES;
var saver = { files, run: RUN, reason, count: 0 };
var closeQuestion = (id) => {
  const answerIt = questions.get(id);
  if (answerIt === void 0) return;
  questions.delete(id);
  out({ relay: "question_closed", id });
  answerIt(CANCEL);
};
var question = (request) => {
  if (request.mode === "url") {
    const { message, url: url3, elicitationId } = request;
    return { mode: "url", message, url: url3, elicitationId };
  }
  return { mode: "form", message: request.message, requestedSchema: "requestedSchema" in request ? request.requestedSchema : void 0 };
};
var web = (url3) => {
  try {
    return ["https:", "http:"].includes(new URL(String(url3)).protocol);
  } catch {
    return false;
  }
};
var choose = (options, kind) => {
  const option = options.find((o) => o.kind === kind);
  return { outcome: option ? { outcome: "selected", optionId: option.optionId } : { outcome: "cancelled" } };
};
var deliver = (value, handlers2) => {
  if (typeof value === "string") {
    handlers2.steer(value);
  } else if ("question" in value) {
    questions.get(value.question)?.(value.answer);
    questions.delete(value.question);
  } else if ("answer" in value) {
    asked2.get(value.answer)?.(value.optionId);
    asked2.delete(value.answer);
  } else {
    for (const [id, answerIt] of asked2) {
      answerIt(null);
      asked2.delete(id);
    }
    for (const id of [...questions.keys()]) closeQuestion(id);
    handlers2.interrupt(value.interrupt);
  }
};
var held = [];
var handlers;
var readInboxLine = (raw, lineNumber) => {
  const read = inboxLine(raw);
  if ("skipped" in read) {
    trace("inbox", { skipped: read.skipped, line: raw });
    process.stderr.write(`acp relay: skipped inbox line ${lineNumber}: ${read.skipped}
`);
    return;
  }
  trace("inbox", read.line);
  const value = read.line;
  if (typeof value !== "string" && "stop" in value) void stop(0);
  else if (handlers === void 0) held.push(value);
  else deliver(value, handlers);
};
var listen = (next) => {
  handlers = next;
  for (const value of held.splice(0)) deliver(value, next);
};
stdin?.each((raw, lineNumber) => {
  if (raw.trim()) readInboxLine(raw, lineNumber);
});
var dialogOf = (toolCallId, raw) => {
  if (!toolCallId?.startsWith("pi-ui-") || raw?.method !== "confirm" && raw?.method !== "select") return {};
  const said = typeof raw.message === "string" ? Array.from(raw.message) : [];
  const message = said.length > 500 ? `${said.slice(0, 500).join("")}\u2026` : said.join("");
  return { dialog: raw.method, ...message ? { message } : {} };
};
var refusesAsks = policy === "deny" || policy === "ask" && !env.RELAY_STEER;
var ask = (call, options) => {
  if (policy === "allow") return choose(options, "allow_once");
  if (refusesAsks) return choose(options, "reject_once");
  const id = `${RUN}-${++asks}`;
  const known = call.sessionId === void 0 ? void 0 : toolCalls.known(call.sessionId, call.toolCallId);
  const raw = call.rawInput ?? known?.rawInput;
  out({
    relay: "ask",
    id,
    title: call.title || known?.title || call.fallbackTitle || "",
    kind: call.kind || known?.kind || "other",
    ...typeof raw?.command === "string" ? { command: raw.command } : Array.isArray(raw?.command) ? { command: raw.command.join(" ") } : {},
    ...dialogOf(call.toolCallId, raw),
    options: options.map((o) => ({ optionId: o.optionId, name: o.name, kind: o.kind }))
  });
  return new Promise(
    (resolve) => asked2.set(id, (optionId) => resolve(optionId ? { outcome: { outcome: "selected", optionId } } : { outcome: { outcome: "cancelled" } }))
  );
};
var elicit = (request, signal) => {
  if (!env.RELAY_STEER) return CANCEL;
  if (request.mode === "url" && !web(request.url)) return CANCEL;
  const id = `${RUN}-q${++asks}`;
  out({ relay: "question", id, ...question(request) });
  return new Promise((resolve) => {
    questions.set(id, resolve);
    if (signal.aborted) closeQuestion(id);
    else signal.addEventListener("abort", () => closeQuestion(id), { once: true });
  });
};
var result = await (env.RELAY_ACP === "2" ? connectV2 : connectV1)({
  input: Readable.toWeb(agent.stdout),
  output: Writable.toWeb(agent.stdin),
  prompt,
  cwd,
  forget,
  quota,
  out,
  fail,
  end,
  reason,
  stop,
  attached,
  savedUpdate: (update) => savedUpdate(saver, update),
  rememberToolCall: (sessionId, call) => toolCalls.remember(sessionId, call),
  ask,
  refusesAsks,
  elicit,
  listen,
  onCancel: (next) => {
    cancel = next;
  },
  onClose: (next, sessionId) => {
    close = next;
    closeSessionId = sessionId;
  }
});
out({ relay: "done", stopReason: result.stopReason });
cancel = async () => {
};
await stop(result.failed ? 1 : 0, true);
