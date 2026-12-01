import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import { useForegroundEpoch } from '../use-foreground-epoch';

type StateListener = (state: AppStateStatus) => void;

let listeners: StateListener[] = [];
let remove: jest.Mock;

beforeEach(() => {
  listeners = [];
  remove = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    listeners.push(listener as StateListener);
    return { remove } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

/** O sistema avisa a troca de estado do app. */
function changeTo(state: AppStateStatus): void {
  act(() => listeners.forEach((listener) => listener(state)));
}

describe('useForegroundEpoch (seção 45)', () => {
  it('sobe a cada volta do app para a frente, e não na ida para o fundo', () => {
    const { result, unmount } = renderHook(() => useForegroundEpoch());
    const start = result.current;

    changeTo('background');
    expect(result.current).toBe(start);

    changeTo('active');
    expect(result.current).toBe(start + 1);

    changeTo('inactive');
    changeTo('active');
    expect(result.current).toBe(start + 2);
    unmount();
  });

  it('um ouvinte só para o app inteiro, solto quando o último sai', () => {
    // Os ouvintes do sistema que este teste abriu e ainda não soltou (conta a
    // partir do começo dele: o espião já chega com uma chamada de fora).
    const adds = () => jest.mocked(AppState.addEventListener).mock.calls.length;
    const before = { adds: adds(), removes: remove.mock.calls.length };
    const open = () => adds() - before.adds - (remove.mock.calls.length - before.removes);
    const first = renderHook(() => useForegroundEpoch());
    const second = renderHook(() => useForegroundEpoch());
    expect(open()).toBe(1);

    changeTo('active');
    expect(first.result.current).toBe(second.result.current);

    first.unmount();
    expect(open()).toBe(1);
    second.unmount();
    expect(open()).toBe(0);
  });
});
