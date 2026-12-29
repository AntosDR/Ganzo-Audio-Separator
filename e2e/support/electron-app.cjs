const { execFileSync } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron, expect } = require('playwright/test');
const ffmpegStatic = require('ffmpeg-static-electron');

const ffmpegPath =
	typeof ffmpegStatic === 'string' ? ffmpegStatic : ffmpegStatic.path;
const projectRoot = path.resolve(__dirname, '../..');

async function createFixture(directory) {
	const audioPath = path.join(directory, 'fixture.wav');
	execFileSync(
		ffmpegPath,
		[
			'-hide_banner',
			'-loglevel',
			'error',
			'-y',
			'-f',
			'lavfi',
			'-i',
			'sine=frequency=440:sample_rate=44100',
			'-t',
			'2',
			'-c:a',
			'pcm_s16le',
			audioPath,
		],
		{ stdio: 'pipe' },
	);
	return audioPath;
}

async function linkOrCopy(sourcePath, destinationPath) {
	try {
		await fs.link(sourcePath, destinationPath);
	} catch (error) {
		if (!['EACCES', 'EXDEV', 'EPERM', 'ENOTSUP'].includes(error.code))
			throw error;
		await fs.copyFile(sourcePath, destinationPath);
	}
}

async function stageRealModels(sourceDirectory, destinationDirectory) {
	await fs.mkdir(destinationDirectory, { recursive: true });
	for (const filename of ['htdemucs.yaml', '955717e8-8726e21a.th']) {
		await linkOrCopy(
			path.join(sourceDirectory, filename),
			path.join(destinationDirectory, filename),
		);
	}
	const whisperDirectory = path.join(destinationDirectory, 'whisper');
	await fs.mkdir(whisperDirectory, { recursive: true });
	const whisperSmallDirectory = path.join(whisperDirectory, 'small');
	await fs.mkdir(whisperSmallDirectory, { recursive: true });
	for (const filename of [
		'config.json',
		'model.bin',
		'tokenizer.json',
		'vocabulary.txt',
	]) {
		await linkOrCopy(
			path.join(sourceDirectory, 'whisper', 'small', filename),
			path.join(whisperSmallDirectory, filename),
		);
	}
}

async function launchGanzo({
	syntheticSeparator = false,
	mockYouTube = false,
	fixturePath,
	modelDirectory,
} = {}) {
	const directory = await fs.mkdtemp(
		path.join(os.tmpdir(), 'ganzo-audio-e2e-'),
	);
	const audioPath = fixturePath ?? (await createFixture(directory));
	const userDataDirectory = path.join(directory, 'user-data');
	const outputDirectory = path.join(directory, 'output');
	await fs.mkdir(outputDirectory, { recursive: true });
	if (modelDirectory) {
		await stageRealModels(
			modelDirectory,
			path.join(userDataDirectory, 'models'),
		);
	}
	if (syntheticSeparator) {
		const syntheticModelDirectory = path.join(userDataDirectory, 'models');
		await fs.mkdir(syntheticModelDirectory, { recursive: true });
		await fs.writeFile(
			path.join(syntheticModelDirectory, 'htdemucs.yaml'),
			'test model fixture',
		);
		await fs.writeFile(
			path.join(syntheticModelDirectory, '955717e8-8726e21a.th'),
			'test weights fixture',
		);
		await fs.writeFile(
			path.join(syntheticModelDirectory, 'htdemucs_6s.yaml'),
			'test precision model fixture',
		);
		await fs.writeFile(
			path.join(syntheticModelDirectory, '5c90dfd2-34c22ccb.th'),
			'test precision weights fixture',
		);
	}
	const application = await electron.launch({
		executablePath: require('electron'),
		args: [
			...(process.platform === 'linux'
				? [
						'--ozone-platform=x11',
						'--no-sandbox',
						'--disable-gpu',
						'--disable-dev-shm-usage',
					]
				: []),
			`--user-data-dir=${userDataDirectory}`,
			projectRoot,
		],
		env: {
			...process.env,
			NODE_ENV: 'production',
			ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
			...(syntheticSeparator
				? {
						PYTHONPATH: [
							path.join(__dirname, '../python-test-support'),
							process.env.PYTHONPATH,
						]
							.filter(Boolean)
							.join(path.delimiter),
					}
				: {}),
		},
		timeout: 45_000,
	});
	const page = await application.firstWindow();
	await expect(
		page.getByRole('heading', { name: '1. Choose your audio source' }),
	).toBeVisible({ timeout: 20_000 });

	await application.evaluate(
		({ dialog }, { selectedPath, selectedOutput }) => {
			dialog.showOpenDialog = async (_window, options) => ({
				canceled: false,
				filePaths: [
					options.title === 'Select an audio file'
						? selectedPath
						: selectedOutput,
				],
			});
		},
		{ selectedPath: audioPath, selectedOutput: outputDirectory },
	);
	if (mockYouTube) {
		const thumbnailUrl = `data:image/svg+xml,${encodeURIComponent(
			'<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="1200"/>',
		)}`;
		await application.evaluate(
			({ ipcMain }, { selectedPath, coverUrl }) => {
				ipcMain.removeHandler('audio:youtube-fetch');
				ipcMain.handle('audio:youtube-fetch', async () => ({
					path: selectedPath,
					name: 'YouTube fixture',
					durationSeconds: 60,
					sampleRate: 44100,
					bitrate: '192 kb/s',
					codec: 'mp3',
					fileSizeBytes: 150_000,
					thumbnailUrl: coverUrl,
				}));
			},
			{ selectedPath: audioPath, coverUrl: thumbnailUrl },
		);
	}

	return {
		application,
		page,
		audioPath,
		outputDirectory,
		async close() {
			await application.close().catch(() => {});
			await fs.rm(directory, { recursive: true, force: true });
		},
	};
}

module.exports = { launchGanzo };
