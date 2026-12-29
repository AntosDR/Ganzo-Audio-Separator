const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const ffmpegStatic = require('ffmpeg-static-electron');
const {
	MODEL_FILES,
	getModelDirectory,
	hasModelFiles,
} = require('./support/model-cache.cjs');

const ffmpegPath =
	typeof ffmpegStatic === 'string' ? ffmpegStatic : ffmpegStatic.path;
const pathEnvKey =
	Object.keys(process.env).find((key) => key.toLowerCase() === 'path') ??
	'PATH';
const modelDirectory = getModelDirectory();
const projectRoot = path.resolve(__dirname, '..');
const backendEntry = path.join(projectRoot, 'backend', 'main.py');
const virtualEnvPython = path.join(
	projectRoot,
	'backend',
	'.venv',
	process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
);
const python =
	process.env.GANZO_E2E_PYTHON ||
	process.env.PYTHON ||
	(fs.existsSync(virtualEnvPython)
		? virtualEnvPython
		: process.platform === 'win32'
			? 'python'
			: 'python3');

fs.mkdirSync(modelDirectory, { recursive: true });
console.log(`E2E model cache: ${modelDirectory}`);

for (const modelId of Object.keys(MODEL_FILES)) {
	if (hasModelFiles(modelDirectory, modelId)) {
		console.log(`Using cached model: ${modelId}`);
		continue;
	}

	console.log(
		`Downloading model required by real-audio E2E tests: ${modelId}`,
	);
	const result = spawnSync(
		python,
		[backendEntry, '--download-model', modelId],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				[pathEnvKey]: [
					path.dirname(ffmpegPath),
					process.env[pathEnvKey],
				]
					.filter(Boolean)
					.join(path.delimiter),
				FFMPEG_PATH: ffmpegPath,
				GANZO_MODEL_DIR: modelDirectory,
			},
		},
	);
	if (result.error) {
		console.error(
			`Could not start the Python model downloader: ${result.error.message}`,
		);
		process.exit(1);
	}
	if (result.status !== 0) {
		console.error(
			`Model download failed for ${modelId} (exit code ${result.status ?? 'unknown'}).`,
		);
		process.exit(result.status ?? 1);
	}
	if (!hasModelFiles(modelDirectory, modelId)) {
		console.error(
			`The downloader did not install all files for ${modelId}.`,
		);
		process.exit(1);
	}
}
