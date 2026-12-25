export interface Deferred<Value> {
  promise: Promise<Value>;
  reject: (reason: unknown) => void;
  resolve: (value: Value) => void;
}

export function createDeferred<Value>(): Deferred<Value> {
  let reject: Deferred<Value>['reject'] = () => undefined;
  let resolve: Deferred<Value>['resolve'] = () => undefined;
  const promise = new Promise<Value>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, reject, resolve };
}
