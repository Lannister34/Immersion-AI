import { getGlobalDispatcher } from 'undici';

type FetchDispatcher = NonNullable<RequestInit['dispatcher']>;

export function dispatcherWithoutTimeouts(): FetchDispatcher {
  return getGlobalDispatcher().compose(
    (dispatch) => (options, handler) => dispatch({ ...options, bodyTimeout: 0, headersTimeout: 0 }, handler),
  ) as unknown as FetchDispatcher;
}
