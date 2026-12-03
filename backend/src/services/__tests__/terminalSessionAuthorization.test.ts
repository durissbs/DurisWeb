import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { EventEmitter } from 'node:events';

const hasActiveWebSession = jest.fn<(...args: unknown[]) => Promise<boolean>>();
const execute = jest.fn<(...args: unknown[]) => Promise<unknown>>();

const pty = {
  pid: 4242,
  onData: jest.fn(),
  onExit: jest.fn(),
  kill: jest.fn(),
  write: jest.fn(),
  resize: jest.fn(),
};

const spawn = jest.fn(() => pty);

jest.unstable_mockModule('node-pty', () => ({
  spawn,
}));
jest.unstable_mockModule('node:fs/promises', () => ({ unlink: jest.fn(async () => {}) }));
jest.unstable_mockModule('../../db/connection.js', () => ({
  pool: { execute },
}));
jest.unstable_mockModule('../sessionService.js', () => ({
  hasActiveWebSession,
}));
jest.unstable_mockModule('../../utils/logger.js', () => ({
  default: { error: jest.fn(), info: jest.fn(), warn: jest.fn() },
}));
jest.unstable_mockModule('../../config/environment.js', () => ({
  getBackendConfiguration: () => ({
    mud: {
      directory: '/tmp/duris-test',
      terminalSandboxBinary: '/usr/bin/custom-bwrap',
      processShell: '/opt/custom-shell',
      processPath: '/usr/local/bin:/usr/bin:/bin',
      processUser: 'duris-test',
      processLocale: 'C.UTF-8',
    },
  }),
}));

const getAccount = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const getUserPermissions = jest.fn<(...args: unknown[]) => Promise<unknown>>();
jest.unstable_mockModule('../../middleware/auth.js', () => ({
  verifyTerminalToken: jest.fn(),
  accountAllowsToken: jest.fn(() => true),
}));
jest.unstable_mockModule('../accountService.js', () => ({
  parseAccountFile: jest.fn(),
  getAccount,
}));
jest.unstable_mockModule('../permissionService.js', () => ({ getUserPermissions }));
const terminalService = await import('../terminalService.js');
const { closeTerminal } = await import('../../realtime/terminalHandlers.js');
const { APPLICATION_MAX_BUFFERED_BYTES } = await import('../../utils/applicationWebSocket.js');

type FakeWebSocket = EventEmitter & {
  readyState: number;
  bufferedAmount: number;
  send: jest.Mock;
  terminate: jest.Mock;
};

function fakeWebSocket(): FakeWebSocket {
  return Object.assign(new EventEmitter(), {
    readyState: 1,
    bufferedAmount: 0,
    send: jest.fn(),
    terminate: jest.fn(),
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('terminal WebSocket session authorization', () => {
  beforeEach(() => {
    hasActiveWebSession.mockReset();
    execute.mockReset();
    pty.onData.mockReset();
    pty.onExit.mockReset();
    pty.kill.mockReset();
    pty.write.mockReset();
    pty.resize.mockReset();
    spawn.mockReset();
    spawn.mockImplementation(() => pty);
  });

  afterEach(async () => {
    await terminalService.cleanupAllSessions();
  });

  it('rejects terminal operations after the bound web session is revoked', async () => {
    execute.mockResolvedValueOnce([{ insertId: 7 }]).mockResolvedValue([]);
    hasActiveWebSession.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    const ws = fakeWebSocket();
    const created = await terminalService.createSession('Cwial', ws as never);

    await expect(
      terminalService.isTerminalOperationAuthorized(
        created.sessionId,
        ws as never,
        'Cwial',
        'web-session-7',
      ),
    ).resolves.toBe(true);
    await expect(
      terminalService.isTerminalOperationAuthorized(
        created.sessionId,
        ws as never,
        'Cwial',
        'web-session-7',
      ),
    ).resolves.toBe(false);
  });

  it('rechecks terminal access while in use and ends the shell once it is gone', async () => {
    execute.mockResolvedValueOnce([{ insertId: 21 }]).mockResolvedValue([]);
    hasActiveWebSession.mockResolvedValue(true);
    getAccount.mockResolvedValue({ isBlocked: false, characters: [] });
    getUserPermissions.mockResolvedValue({ role: 'player', adminPermissions: [] });
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    try {
      const ws = fakeWebSocket();
      const created = await terminalService.createSession('Cwial', ws as never);
      const check = () =>
        terminalService.isTerminalOperationAuthorized(
          created.sessionId,
          ws as never,
          'Cwial',
          'web-session-21',
        );
      // Within 30 seconds of the last check, no permission lookup.
      now.mockReturnValue(1_020_000);
      await expect(check()).resolves.toBe(true);
      expect(getUserPermissions).not.toHaveBeenCalled();
      // After that, the lost grant ends the shell.
      now.mockReturnValue(1_031_000);
      await expect(check()).resolves.toBe(false);
      expect(terminalService.getAccountSessions('Cwial')).toEqual([]);
      expect(pty.kill).toHaveBeenCalled();
    } finally {
      now.mockRestore();
    }
  });

  it('ends shells of an account named with different letter case', async () => {
    execute.mockResolvedValueOnce([{ insertId: 22 }]).mockResolvedValue([]);
    await terminalService.createSession('Cwial', fakeWebSocket() as never);
    await terminalService.cleanupAccountSessions('cWIAL');
    expect(terminalService.getAccountSessions('Cwial')).toEqual([]);
  });

  it('removes the old socket binding when an account reconnects', async () => {
    execute.mockResolvedValueOnce([{ insertId: 8 }]).mockResolvedValue([]);
    hasActiveWebSession.mockResolvedValue(true);

    const firstSocket = fakeWebSocket();
    const secondSocket = fakeWebSocket();
    const first = await terminalService.createSession('Cwial', firstSocket as never);
    const rebound = await terminalService.createSession('Cwial', secondSocket as never);

    expect(rebound.sessionId).toBe(first.sessionId);
    expect(terminalService.getSessionByWebSocket(firstSocket as never)).toBeUndefined();
    expect(terminalService.getSessionByWebSocket(secondSocket as never)).toBe(first.sessionId);
  });

  it('rejects an operation if its terminal moved to another socket during session validation', async () => {
    execute.mockResolvedValueOnce([{ insertId: 18 }]).mockResolvedValue([]);
    const first = fakeWebSocket();
    const second = fakeWebSocket();
    await terminalService.createSession('Cwial', first as never);
    const gate = deferred<boolean>();
    hasActiveWebSession.mockReturnValueOnce(gate.promise);
    const authorized = terminalService.isTerminalOperationAuthorized(
      18,
      first as never,
      'Cwial',
      'sid',
    );
    await terminalService.createSession('Cwial', second as never);
    gate.resolve(true);
    await expect(authorized).resolves.toBe(false);
    expect(terminalService.getSessionByWebSocket(second as never)).toBe(18);
  });

  it('keeps failed terminal persistence diagnostics out of logs', async () => {
    const { default: logger } = await import('../../utils/logger.js');
    const error = Object.assign(new Error('private SQL /account/path 192.0.2.1'), {
      code: 'ER_ACCESS_DENIED_ERROR',
    });
    execute.mockRejectedValueOnce(error);
    const result = await terminalService.createSession('Cwial', fakeWebSocket() as never);
    expect(result.error).toBeDefined();
    expect(logger.error).toHaveBeenCalledWith('Error creating terminal session:', {
      code: 'ER_ACCESS_DENIED_ERROR',
    });
    expect(JSON.stringify(jest.mocked(logger.error).mock.calls)).not.toMatch(
      /private SQL|account\/path|192\.0\.2\.1/,
    );
    expect(JSON.stringify(jest.mocked(logger.error).mock.calls)).toContain(
      'ER_ACCESS_DENIED_ERROR',
    );
  });

  it('passes an isolated tmux namespace and bashrc path to the PTY', async () => {
    execute.mockResolvedValueOnce([{ insertId: 12 }]).mockResolvedValue([]);

    const ws = fakeWebSocket();
    await terminalService.createSession('Cwial', ws as never);

    const [sandboxBinary, commandArgs, options] = spawn.mock.calls[0] as unknown as [
      string,
      string[],
      { env: Record<string, string> },
    ];
    expect(sandboxBinary).toBe('/usr/bin/custom-bwrap');
    expect(options.env.DURIS_TMUX_SESSION).toBe('duris-Cwial-12');
    expect(options.env.DURIS_BASHRC_PATH).toBe('/tmp/.duris_bashrc-12');
    expect(options.env.SHELL).toBe('/opt/custom-shell');
    expect(options.env.DURIS_TMUX_SHELL_COMMAND).toBe(
      "'/opt/custom-shell' --rcfile '/tmp/.duris_bashrc-12'",
    );
    expect(commandArgs.join(' ')).toContain('$DURIS_TMUX_SESSION');
    expect(commandArgs.join(' ')).toContain('$DURIS_BASHRC_PATH');
    expect(commandArgs.join(' ')).toContain('$DURIS_TMUX_SHELL_COMMAND');
    expect(commandArgs.join(' ')).not.toContain('bash --rcfile');
  });

  it('destroys all active terminal sessions for an account', async () => {
    execute.mockResolvedValueOnce([{ insertId: 13 }]).mockResolvedValue([]);

    const ws = fakeWebSocket();
    await terminalService.createSession('Cwial', ws as never);
    await terminalService.cleanupAccountSessions('Cwial');

    expect(terminalService.getAccountSessions('Cwial')).toEqual([]);
    expect(terminalService.getActiveSessionCount()).toBe(0);
    expect(pty.kill).toHaveBeenCalledTimes(1);
  });

  it('uses an account- and session-specific tmux namespace', () => {
    expect(terminalService.getTerminalSessionName('Cwial', 8)).toBe('duris-Cwial-8');
    expect(terminalService.getTerminalSessionName('name with spaces', 9)).toMatch(
      /^duris-name_with_spaces-9$/,
    );
  });

  it('delivers normal terminal output through the shared bound and refuses a stalled consumer', async () => {
    execute.mockResolvedValueOnce([{ insertId: 14 }]).mockResolvedValue([]);
    const ws = fakeWebSocket();
    await terminalService.createSession('Cwial', ws as never);
    const onData = pty.onData.mock.calls[0][0] as (data: string) => void;
    onData('ordinary terminal output');
    expect(ws.send).toHaveBeenCalledWith(
      JSON.stringify({
        type: 'TERMINAL_OUTPUT',
        data: 'ordinary terminal output',
      }),
      expect.any(Function),
    );
    const sent = ws.send.mock.calls.length;
    ws.bufferedAmount = APPLICATION_MAX_BUFFERED_BYTES;
    onData('slow consumer');
    expect(ws.terminate).toHaveBeenCalledTimes(1);
    expect(ws.send).toHaveBeenCalledTimes(sent);
  });

  it('does not create a PTY after its socket closes during the initial database insert', async () => {
    const insert = deferred<unknown>();
    execute.mockReturnValueOnce(insert.promise).mockResolvedValue([]);
    const ws = fakeWebSocket();
    const creating = terminalService.createSession('Cwial', ws as never);
    ws.readyState = 3;
    ws.emit('close');
    insert.resolve([{ insertId: 900001 }]);
    expect((await creating).sessionId).toBe(-1);
    expect(spawn).not.toHaveBeenCalled();
    expect(terminalService.getActiveSessionCount()).toBe(0);
  });

  it('serializes concurrent creation for the same account', async () => {
    const insert = deferred<unknown>();
    execute.mockReturnValueOnce(insert.promise).mockResolvedValue([{ insertId: 900002 }]);
    const ws = fakeWebSocket();
    const first = terminalService.createSession('Cwial', ws as never);
    const second = terminalService.createSession('Cwial', ws as never);
    insert.resolve([{ insertId: 900002 }]);
    const results = await Promise.all([first, second]);
    expect(results[1].sessionId).toBe(results[0].sessionId);
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(
      execute.mock.calls.filter(([sql]) => String(sql).startsWith('INSERT INTO terminal_sessions')),
    ).toHaveLength(1);
  });

  it('cancels pending creation when account-wide terminal cleanup happens before the insert completes', async () => {
    const insert = deferred<unknown>();
    execute.mockReturnValueOnce(insert.promise).mockResolvedValue([]);
    const creating = terminalService.createSession('Cwial', fakeWebSocket() as never);
    const logout = terminalService.cleanupAccountSessions('Cwial');
    insert.resolve([{ insertId: 900003 }]);
    await Promise.all([creating, logout]);
    expect(spawn).not.toHaveBeenCalled();
    expect(terminalService.getActiveSessionCount()).toBe(0);
  });

  it('cancels an open socket terminal before its pending insert can spawn a child', async () => {
    const insert = deferred<unknown>();
    execute.mockReturnValueOnce(insert.promise).mockResolvedValue([]);
    const ws = fakeWebSocket();
    const creating = terminalService.createSession('Cwial', ws as never);
    await closeTerminal(ws as never);
    expect(ws.readyState).toBe(1);
    insert.resolve([{ insertId: 900020 }]);
    await creating;
    expect(spawn).not.toHaveBeenCalled();
    expect(terminalService.getActiveSessionCount()).toBe(0);
  });

  it('stops an open socket pending PID-update child immediately and ignores other sockets', async () => {
    const update = deferred<unknown>();
    execute
      .mockResolvedValueOnce([{ insertId: 900021 }])
      .mockReturnValueOnce(update.promise)
      .mockResolvedValue([]);
    const ws = fakeWebSocket();
    const creating = terminalService.createSession('Cwial', ws as never);
    await Promise.resolve();
    try {
      expect(terminalService.getSessionByWebSocket(ws as never)).toBeUndefined();
      await closeTerminal(fakeWebSocket() as never);
      expect(pty.kill).not.toHaveBeenCalled();
      await closeTerminal(ws as never);
      expect(pty.kill).toHaveBeenCalledTimes(1);
      expect(terminalService.getActiveSessionCount()).toBe(0);
      ws.send.mockClear();
      const onData = pty.onData.mock.calls[0][0] as (data: string) => void;
      onData('REVOKED_TERMINAL_SENTINEL');
      expect(ws.send).not.toHaveBeenCalled();
      expect(ws.readyState).toBe(1);
    } finally {
      update.resolve([]);
      await creating;
    }
  });

  it('kills and removes a spawned PTY when its PID update fails', async () => {
    execute
      .mockResolvedValueOnce([{ insertId: 900004 }])
      .mockRejectedValueOnce(new Error('fixture PID update failed'))
      .mockResolvedValue([]);
    expect((await terminalService.createSession('Cwial', fakeWebSocket() as never)).sessionId).toBe(
      -1,
    );
    expect(pty.kill).toHaveBeenCalledTimes(1);
    expect(terminalService.getActiveSessionCount()).toBe(0);
  });

  it('kills the PTY immediately while final output logging is blocked', async () => {
    execute.mockResolvedValueOnce([{ insertId: 900005 }]).mockResolvedValue([]);
    const ws = fakeWebSocket();
    const created = await terminalService.createSession('Cwial', ws as never);
    const onData = pty.onData.mock.calls[0][0] as (data: string) => void;
    onData('final fixture output');
    const log = deferred<unknown>();
    execute.mockReturnValueOnce(log.promise).mockResolvedValue([]);
    const closing = terminalService.destroySession(created.sessionId);
    try {
      expect(pty.kill).toHaveBeenCalledTimes(1);
      expect(terminalService.getSessionByWebSocket(ws as never)).toBeUndefined();
    } finally {
      log.resolve([]);
      await closing;
    }
  });

  it('cleans up a socket that closes while its PID update is pending', async () => {
    const update = deferred<unknown>();
    execute
      .mockResolvedValueOnce([{ insertId: 900006 }])
      .mockReturnValueOnce(update.promise)
      .mockResolvedValue([]);
    const ws = fakeWebSocket();
    const creating = terminalService.createSession('Cwial', ws as never);
    await Promise.resolve();
    expect(spawn).toHaveBeenCalledTimes(1);
    ws.readyState = 3;
    ws.emit('close');
    try {
      expect(pty.kill).toHaveBeenCalledTimes(1);
      expect(terminalService.getActiveSessionCount()).toBe(0);
    } finally {
      update.resolve([]);
      expect((await creating).sessionId).toBe(-1);
    }
  });

  it('hides pending PID updates from operation dispatch without destroying the terminal', async () => {
    const update = deferred<unknown>();
    execute
      .mockResolvedValueOnce([{ insertId: 900008 }])
      .mockReturnValueOnce(update.promise)
      .mockResolvedValue([]);
    hasActiveWebSession.mockResolvedValue(true);
    const ws = fakeWebSocket();
    const creating = terminalService.createSession('Cwial', ws as never);
    await Promise.resolve();
    try {
      expect(terminalService.getActiveSessionCount()).toBe(1);
      expect(terminalService.getSessionByWebSocket(ws as never)).toBeUndefined();
      expect(pty.kill).not.toHaveBeenCalled();
    } finally {
      update.resolve([]);
      await creating;
    }
    expect(terminalService.getSessionByWebSocket(ws as never)).toBe(900008);
    await expect(
      terminalService.isTerminalOperationAuthorized(900008, ws as never, 'Cwial', 'web-session-8'),
    ).resolves.toBe(true);
    await expect(terminalService.writeInput(900008, 'ready input')).resolves.toBe(true);
    expect(terminalService.resizeTerminal(900008, 100, 30)).toBe(true);
    expect(pty.write).toHaveBeenCalledWith('ready input');
    expect(pty.resize).toHaveBeenCalledWith(100, 30);
    expect(pty.kill).not.toHaveBeenCalled();
  });

  it('handles PTY exit before its PID update completes without resurrecting the session', async () => {
    const update = deferred<unknown>();
    execute
      .mockResolvedValueOnce([{ insertId: 900007 }])
      .mockReturnValueOnce(update.promise)
      .mockResolvedValue([]);
    const creating = terminalService.createSession('Cwial', fakeWebSocket() as never);
    await Promise.resolve();
    const onExit = pty.onExit.mock.calls[0][0] as (event: {
      exitCode: number;
      signal: number;
    }) => void;
    onExit({ exitCode: 0, signal: 0 });
    update.resolve([]);
    expect((await creating).sessionId).toBe(-1);
    expect(terminalService.getActiveSessionCount()).toBe(0);
    expect(pty.kill).toHaveBeenCalledTimes(1);
  });
});
