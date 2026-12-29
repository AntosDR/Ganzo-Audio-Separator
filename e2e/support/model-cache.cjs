const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MODEL_FILES = {
	'separation-fast': ['htdemucs.yaml', '955717e8-8726e21a.th'],
	'whisper-small': [
		path.join('whisper', 'small', 'config.json'),
		path.join('whisper', 'small', 'model.bin'),
		path.join('whisper', 'small', 'tokenizer.json'),
		path.join('whisper', 'small', 'vocabulary.txt'),
	],
};

function getApplicationModelDirectory() {
	if (process.platform === 'win32') {
		return path.join(
			process.env.APPDATA ||
				path.join(os.homedir(), 'AppData', 'Roaming'),
			'ganzo-audio-separator',
			'models',
		);
	}
	if (process.platform === 'darwin') {
		return path.join(
			os.homedir(),
			'Library',
			'Application Support',
			'ganzo-audio-separator',
			'models',
		);
	}
	return path.join(
		process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'),
		'ganzo-audio-separator',
		'models',
	);
}

function getPersistentTestCacheDirectory() {
	let cacheRoot;
	if (process.platform === 'win32') {
		cacheRoot =
			process.env.LOCALAPPDATA ||
			path.join(os.homedir(), 'AppData', 'Local');
	} else if (process.platform === 'darwin') {
		cacheRoot = path.join(os.homedir(), 'Library', 'Caches');
	} else {
		cacheRoot =
			process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache');
	}
	return path.join(cacheRoot, 'ganzo-audio-separator', 'e2e-models');
}

function getModelDirectory() {
	const configuredDirectory = process.env.GANZO_E2E_MODEL_DIR;
	if (configuredDirectory) return path.resolve(configuredDirectory);

	const applicationDirectory = getApplicationModelDirectory();
	if (fs.existsSync(applicationDirectory)) return applicationDirectory;

	return getPersistentTestCacheDirectory();
}

function hasModelFiles(modelDirectory, modelId) {
	const requiredFiles = MODEL_FILES[modelId];
	return (
		requiredFiles !== undefined &&
		requiredFiles.every((file) =>
			fs.existsSync(path.join(modelDirectory, file)),
		)
	);
}

module.exports = { MODEL_FILES, getModelDirectory, hasModelFiles };
