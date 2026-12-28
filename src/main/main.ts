/* eslint global-require: off, no-console: off, promise/always-return: off */

/**
 * This module executes inside of electron's main process. You can start
 * electron renderer process from here and communicate with the other processes
 * through IPC.
 *
 * When running `npm run build`, this file is compiled to
 * `./release/app/dist/main/main.js` using electron-vite.
 */
import path from 'path';
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import {
	app,
	BrowserWindow,
	shell,
	dialog,
	ipcMain,
	IpcMainInvokeEvent,
} from 'electron';
import log from 'electron-log';
import MenuBuilder from './menu';
import { resolveHtmlPath } from './util';
import startAutoUpdates from './updates';
import { AudioFileService } from './audio-file-service';
import { resolveFfmpegPath } from './ffmpeg-path';
import type { AudioBackendEvent, AudioTrack } from '../shared/audio-contract';

console.log('Running in', process.env.NODE_ENV, 'mode');

let mainWindow: BrowserWindow | null = null;
const appRoot = app.isPackaged
	? app.getAppPath()
	: path.resolve(__dirname, '../../../..');
const ffmpegPath = resolveFfmpegPath({
	isPackaged: app.isPackaged,
	resourcesPath: process.resourcesPath,
	appPath: appRoot,
});
const audioFileService = new AudioFileService(ffmpegPath);
const audioExtensions = new Set(['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac']);
const backendToken = randomBytes(32).toString('hex');
let backendProcess: ChildProcess | null = null;
let backendPort: number | null = null;
let backendStart: Promise<void> | null = null;
let selectedAudioPath: string | null = null;
let selectedOutputDirectory: string | null = null;
let activeProcessingRequests = 0;
let separatorProgressBuffer = '';
let separatorProgressPasses = 1;
let separatorProgressPass = 0;
let lastRawSeparatorPercent = -1;
let lastMappedSeparatorPercent = 5;

/** Accepts IPC only from the top-level frame of the current application window. */
const trusted = (event: IpcMainInvokeEvent) =>
	mainWindow !== null &&
	event.sender === mainWindow.webContents &&
	event.senderFrame?.top === event.senderFrame &&
	event.senderFrame?.url === mainWindow.webContents.getURL();

/** Starts the packaged sidecar or the local Python entry point exactly once. */
function startBackend(): Promise<void> {
	if (backendStart) return backendStart;
	backendStart = new Promise((resolve, reject) => {
		const packagedBinary = path.join(
			process.resourcesPath,
			'backend',
			process.platform === 'win32'
				? 'ganzo-sidecar.exe'
				: 'ganzo-sidecar',
		);
		const virtualEnvPython = path.join(
			appRoot,
			'backend',
			'.venv',
			process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
		);
		const command = app.isPackaged
			? packagedBinary
			: (process.env.PYTHON ??
				(fs.existsSync(virtualEnvPython)
					? virtualEnvPython
					: process.platform === 'win32'
						? 'python'
						: 'python3'));
		const args = app.isPackaged
			? []
			: [path.join(appRoot, 'backend', 'main.py')];
		const pathEnvKey =
			Object.keys(process.env).find(
				(key) => key.toLowerCase() === 'path',
			) ?? 'PATH';
		const child = spawn(command, args, {
			stdio: ['ignore', 'pipe', 'pipe'],
			env: {
				...process.env,
				[pathEnvKey]: [
					path.dirname(ffmpegPath),
					process.env[pathEnvKey],
				]
					.filter(Boolean)
					.join(path.delimiter),
				GANZO_AUTH_TOKEN: backendToken,
				GANZO_MODEL_DIR: path.join(app.getPath('userData'), 'models'),
				GANZO_WORK_DIR: path.join(
					app.getPath('temp'),
					'ganzo-audio-separator',
				),
				FFMPEG_PATH: ffmpegPath,
			},
		});
		backendProcess = child;
		let stdoutBuffer = '';
		let diagnostics = '';
		let settled = false;
		const timeout = setTimeout(() => {
			if (settled) return;
			settled = true;
			backendStart = null;
			child.kill();
			reject(
				new Error(
					'The audio processing sidecar did not start in time.',
				),
			);
		}, 30_000);

		child.stdout.on('data', (chunk: Buffer) => {
			stdoutBuffer += chunk.toString();
			const lines = stdoutBuffer.split(/\r?\n/);
			stdoutBuffer = lines.pop() ?? '';
			for (const line of lines) {
				try {
					const event = JSON.parse(line) as
						{ type: 'ready'; port: number } | AudioBackendEvent;
					if (event.type === 'ready') {
						backendPort = event.port;
						if (!settled) {
							settled = true;
							clearTimeout(timeout);
							resolve();
						}
					} else if (mainWindow && !mainWindow.isDestroyed()) {
						mainWindow.webContents.send(
							'audio:backend-event',
							event,
						);
					}
				} catch {
					log.warn('Ignoring malformed sidecar event.');
				}
			}
		});
		child.stderr.on('data', (chunk: Buffer) => {
			const output = chunk.toString();
			diagnostics = `${diagnostics}${output}`.slice(-4000);
			if (activeProcessingRequests > 0) {
				const bufferedOutput = separatorProgressBuffer + output;
				const progressMatches = [
					...bufferedOutput.matchAll(/(\d{1,3})%\|/g),
				];
				separatorProgressBuffer = bufferedOutput.slice(-16);
				for (const match of progressMatches) {
					const percent = Number(match[1]);
					const passReset =
						lastRawSeparatorPercent >= 80 &&
						percent < 20 &&
						separatorProgressPass < separatorProgressPasses - 1;
					if (passReset) separatorProgressPass += 1;
					if (
						(percent > lastRawSeparatorPercent || passReset) &&
						percent <= 100
					) {
						lastRawSeparatorPercent = percent;
						const mappedPercent =
							5 +
							((separatorProgressPass + percent / 100) * 60) /
								separatorProgressPasses;
						if (mappedPercent > lastMappedSeparatorPercent) {
							lastMappedSeparatorPercent = mappedPercent;
							if (mainWindow && !mainWindow.isDestroyed()) {
								mainWindow.webContents.send(
									'audio:backend-event',
									{
										type: 'progress',
										stage: 'Separating stems',
										percent: mappedPercent,
									} satisfies AudioBackendEvent,
								);
							}
						}
					}
				}
			}
			log.warn('Audio sidecar:', output.trim());
		});
		child.once('error', (error) => {
			clearTimeout(timeout);
			backendPort = null;
			backendProcess = null;
			backendStart = null;
			if (!settled) {
				settled = true;
				reject(
					new Error(
						`Could not start the audio sidecar: ${error.message}`,
					),
				);
			}
		});
		child.once('exit', (code) => {
			backendPort = null;
			backendProcess = null;
			backendStart = null;
			if (!settled) {
				clearTimeout(timeout);
				settled = true;
				reject(
					new Error(
						`The audio sidecar exited before starting${code == null ? '' : ` (code ${code})`}.${diagnostics ? ` ${diagnostics}` : ''}`,
					),
				);
			}
		});
	});
	return backendStart;
}

/** Sends an authenticated request to the loopback-only Python sidecar. */
async function backendRequest<T>(
	endpoint: string,
	method = 'GET',
	payload?: unknown,
	timeoutMs?: number,
): Promise<T> {
	await startBackend();
	if (!backendPort) throw new Error('The audio sidecar is not available.');
	const response = await fetch(`http://127.0.0.1:${backendPort}${endpoint}`, {
		method,
		...(timeoutMs === undefined
			? {}
			: { signal: AbortSignal.timeout(timeoutMs) }),
		headers: {
			authorization: `Bearer ${backendToken}`,
			...(payload ? { 'content-type': 'application/json' } : {}),
		},
		...(payload ? { body: JSON.stringify(payload) } : {}),
	});
	const result = (await response.json()) as {
		detail?: string;
	} & T;
	if (!response.ok)
		throw new Error(
			result.detail ?? `Sidecar request failed (${response.status}).`,
		);
	return result;
}

/** Inspects one supported audio file and returns renderer-safe metadata. */
async function inspectAudio(filePath: string): Promise<AudioTrack> {
	if (!fs.existsSync(filePath))
		throw new Error('The selected audio file is unavailable.');
	return audioFileService.inspect(filePath);
}

ipcMain.handle('audio:select', async (event) => {
	if (!trusted(event) || !mainWindow) throw new Error('Untrusted renderer.');
	const result = await dialog.showOpenDialog(mainWindow, {
		title: 'Select an audio file',
		properties: ['openFile'],
		filters: [{ name: 'Audio files', extensions: [...audioExtensions] }],
	});
	if (result.canceled || result.filePaths.length === 0) return null;
	const selected = await inspectAudio(result.filePaths[0]);
	selectedAudioPath = selected.path;
	return selected;
});

ipcMain.handle('audio:inspect-drop', async (event, filePath: unknown) => {
	if (!trusted(event) || typeof filePath !== 'string')
		throw new Error('Untrusted or invalid request.');
	const selected = await inspectAudio(filePath);
	selectedAudioPath = selected.path;
	return selected;
});

ipcMain.handle('audio:choose-output', async (event) => {
	if (!trusted(event) || !mainWindow) throw new Error('Untrusted renderer.');
	const result = await dialog.showOpenDialog(mainWindow, {
		title: 'Choose output folder',
		properties: ['openDirectory', 'createDirectory'],
	});
	selectedOutputDirectory = result.canceled
		? null
		: (result.filePaths[0] ?? null);
	return selectedOutputDirectory;
});

ipcMain.handle('audio:models', async (event) => {
	if (!trusted(event)) throw new Error('Untrusted renderer.');
	return backendRequest('/models/status', 'GET', undefined, 30_000);
});

ipcMain.handle('audio:download-model', async (event, request: unknown) => {
	if (
		!trusted(event) ||
		!request ||
		typeof request !== 'object' ||
		!('modelId' in request) ||
		!('requestId' in request) ||
		typeof request.modelId !== 'string' ||
		typeof request.requestId !== 'string'
	)
		throw new Error('Invalid model download request.');
	return backendRequest('/models/download', 'POST', request);
});

ipcMain.handle(
	'audio:cancel-model-download',
	async (event, requestId: unknown) => {
		if (!trusted(event) || typeof requestId !== 'string')
			throw new Error('Untrusted or invalid request.');
		return backendRequest(
			`/models/download/${encodeURIComponent(requestId)}/cancel`,
			'POST',
		);
	},
);

ipcMain.handle('audio:clear-models', async (event) => {
	if (!trusted(event)) throw new Error('Untrusted renderer.');
	return backendRequest('/models', 'DELETE');
});

ipcMain.handle('audio:youtube-fetch', async (event, url: unknown) => {
	if (!trusted(event) || typeof url !== 'string')
		throw new Error('Untrusted or invalid request.');
	const fetched = await backendRequest<{
		path: string;
		title: string;
		thumbnail: string | null;
	}>('/youtube/fetch', 'POST', { url });
	const selected = await inspectAudio(fetched.path);
	selectedAudioPath = selected.path;
	return {
		...selected,
		name: fetched.title,
		thumbnailUrl: fetched.thumbnail,
	};
});

ipcMain.handle('audio:process', async (event, request: unknown) => {
	if (!trusted(event) || !request || typeof request !== 'object')
		throw new Error('Untrusted or invalid request.');
	if (
		!('inputPath' in request) ||
		!('outputDir' in request) ||
		typeof request.inputPath !== 'string' ||
		typeof request.outputDir !== 'string' ||
		request.inputPath !== selectedAudioPath ||
		request.outputDir !== selectedOutputDirectory
	)
		throw new Error(
			'Choose a valid source audio file and output folder first.',
		);
	if (activeProcessingRequests === 0) {
		separatorProgressBuffer = '';
		separatorProgressPasses =
			'profile' in request && request.profile === 'precision' ? 2 : 1;
		separatorProgressPass = 0;
		lastRawSeparatorPercent = -1;
		lastMappedSeparatorPercent = 5;
	}
	activeProcessingRequests += 1;
	try {
		return await backendRequest<{ outputs: string[] }>(
			'/process',
			'POST',
			request,
		);
	} finally {
		activeProcessingRequests -= 1;
		if (activeProcessingRequests === 0) separatorProgressBuffer = '';
	}
});

ipcMain.handle('audio:reveal-output', async (event, outputPath: unknown) => {
	if (!trusted(event) || typeof outputPath !== 'string')
		throw new Error('Untrusted or invalid request.');
	if (
		!selectedOutputDirectory ||
		!fs.existsSync(outputPath) ||
		(() => {
			const relative = path.relative(
				path.resolve(selectedOutputDirectory),
				path.resolve(outputPath),
			);
			return (
				!relative ||
				relative.startsWith('..') ||
				path.isAbsolute(relative)
			);
		})()
	)
		throw new Error(
			'The output path is not inside the selected output folder.',
		);
	shell.showItemInFolder(outputPath);
});

app.on('before-quit', () => {
	backendProcess?.kill();
});

if (process.env.NODE_ENV === 'production') {
	process.setSourceMapsEnabled(true);
}

const isDebug =
	process.env.NODE_ENV === 'development' || process.env.DEBUG_PROD === 'true';

if (isDebug) {
	app.commandLine.appendSwitch('enable-logging');
}

if (isDebug) {
	void import('electron-debug')
		.then(({ default: debug }) => debug())
		.catch(console.error);
}

app.on('child-process-gone', (_event, details) => {
	log.error('An Electron child process exited unexpectedly', details);
});

/** Installs React Developer Tools when the app is running in debug mode. */
const installExtensions = async () => {
	const { installExtension, REACT_DEVELOPER_TOOLS } =
		await import('electron-devtools-installer');
	return installExtension(REACT_DEVELOPER_TOOLS, {
		forceDownload: !!process.env.UPGRADE_EXTENSIONS,
	}).catch(console.log);
};

/** Creates the secured renderer window and installs its application menu. */
const createWindow = async () => {
	if (isDebug) {
		await installExtensions();
	}

	const RESOURCES_PATH = app.isPackaged
		? path.join(process.resourcesPath, 'assets')
		: path.join(app.getAppPath(), 'assets');

	/** Resolves an application asset from the packaged or development assets folder. */
	const getAssetPath = (...paths: string[]): string => {
		return path.join(RESOURCES_PATH, ...paths);
	};

	console.log('Creating main window...');

	try {
		const preloadPath = path.join(__dirname, '../preload/preload.js');
		const assetPath = getAssetPath('icon.png');
		mainWindow = new BrowserWindow({
			show: false,
			width: 1024,
			height: 800,
			icon: assetPath,
			webPreferences: {
				preload: preloadPath,
				contextIsolation: true,
				nodeIntegration: false,
				sandbox: true,
			},
		});
		console.log('Main window created');
	} catch (error) {
		console.error('Failed to create the main window', error);
		throw error;
	}

	mainWindow.on('ready-to-show', () => {
		if (!mainWindow) {
			console.error('mainWindow is not defined');
			throw new Error('"mainWindow" is not defined');
		}
		if (process.env.START_MINIMIZED) {
			mainWindow.minimize();
		} else {
			mainWindow.show();
		}
	});

	mainWindow.on('closed', () => {
		mainWindow = null;
	});

	const menuBuilder = new MenuBuilder(mainWindow);
	menuBuilder.buildMenu();

	// Open urls in the user's browser
	mainWindow.webContents.setWindowOpenHandler((edata) => {
		if (/^https:\/\//.test(edata.url)) {
			void shell.openExternal(edata.url);
		}
		return { action: 'deny' };
	});
	mainWindow.webContents.on('will-navigate', (event, navigationUrl) => {
		const currentUrl = mainWindow?.webContents.getURL();
		if (!currentUrl || navigationUrl !== currentUrl) event.preventDefault();
	});

	await mainWindow.loadURL(resolveHtmlPath('index.html'));
};

/**
 * Add event listeners...
 */

app.on('window-all-closed', () => {
	// Respect the OSX convention of having the application in memory even
	// after all windows have been closed
	if (process.platform !== 'darwin') {
		app.quit();
	}
});

/** Logs a window startup failure and disposes of the failed window. */
function reportWindowError(error: unknown) {
	log.error('Failed to create the application window', error);
	mainWindow?.destroy();
	mainWindow = null;
}

/** Recreates the main window when macOS reactivates the application. */
function onActivate() {
	// Reopening a macOS window must not initialize another updater.
	if (mainWindow === null) {
		void createWindow().catch(reportWindowError);
	}
}

app.whenReady()
	.then(async () => {
		await createWindow();
		startAutoUpdates();
		app.on('activate', onActivate);
	})
	.catch((error: unknown) => {
		reportWindowError(error);
		app.quit();
	});
