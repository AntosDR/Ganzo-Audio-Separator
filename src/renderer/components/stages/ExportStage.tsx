import type {
	AudioProcessRequest,
	AudioTrack,
} from '../../../shared/audio-contract';
import { SEPARATION_MODES } from './separation-modes';

type ExportStageProps = {
	track: AudioTrack | null;
	mode: AudioProcessRequest['mode'] | null;
	profile: AudioProcessRequest['profile'];
	useGpu: boolean;
	outputFormat: AudioProcessRequest['outputFormat'];
	outputDir: string;
	processing: boolean;
	progress: number | null;
	progressStage: string;
	outputs: string[];
	onProfileChange: (profile: AudioProcessRequest['profile']) => void;
	onUseGpuChange: (enabled: boolean) => void;
	onOutputFormatChange: (format: AudioProcessRequest['outputFormat']) => void;
	onChooseOutput: () => void;
	onOpenFile: (outputPath: string) => void;
	onOpenOutput: (outputPath: string) => void;
	onPrevious: () => void;
	onStartProcessing: () => void;
};

function getFileName(filePath: string) {
	const separator = Math.max(
		filePath.lastIndexOf('/'),
		filePath.lastIndexOf('\\'),
	);
	return filePath.slice(separator + 1);
}

function getParentDirectory(filePath: string) {
	const separator = Math.max(
		filePath.lastIndexOf('/'),
		filePath.lastIndexOf('\\'),
	);
	if (separator < 0) return '';
	if (separator === 0) return filePath[0];
	if (separator === 2 && /^[a-z]:[\\/]/i.test(filePath)) {
		return filePath.slice(0, 3);
	}
	return filePath.slice(0, separator);
}

function getStemLabel(outputPath: string, outputDirectory: string) {
	const fileName = getFileName(outputPath);
	const extensionIndex = fileName.lastIndexOf('.');
	let stem =
		extensionIndex > 0 ? fileName.slice(0, extensionIndex) : fileName;
	const trackPrefix = `${getFileName(outputDirectory)}-`;
	if (stem.toLowerCase().startsWith(trackPrefix.toLowerCase())) {
		stem = stem.slice(trackPrefix.length);
	}
	stem = stem.replace(/-\d+$/, '').replace(/_/g, '-').toLowerCase();

	const labels: Record<string, string> = {
		drums: 'Drums',
		'no-drums': 'No Drums',
		vocals: 'Vocals',
		voice: 'Vocals',
		guitar: 'Guitar',
		bass: 'Bass',
		piano: 'Piano',
		other: 'Other',
		instrumental: 'Instrumental',
		click: 'Click',
		lyrics: 'Lyrics',
		'drums-with-click': 'Drums + Click',
		'no-drums-with-click': 'No Drums + Click',
	};
	return (
		labels[stem] ??
		stem
			.replace(/-/g, ' ')
			.replace(/\b\w/g, (letter) => letter.toUpperCase())
	);
}

function getStemIcon(label: string) {
	const normalized = label.toLowerCase();
	if (normalized.includes('vocal') || normalized.includes('voice'))
		return '🎤';
	if (normalized.includes('no drums')) return '🎧';
	if (normalized.includes('drum') || normalized.includes('click'))
		return '🥁';
	if (normalized.includes('guitar') || normalized.includes('bass'))
		return '🎸';
	if (normalized.includes('piano')) return '🎹';
	if (normalized.includes('lyric')) return '📝';
	return '🎼';
}

export function ExportStage({
	track,
	mode,
	profile,
	useGpu,
	outputFormat,
	outputDir,
	processing,
	progress,
	progressStage,
	outputs,
	onProfileChange,
	onUseGpuChange,
	onOutputFormatChange,
	onChooseOutput,
	onOpenFile,
	onOpenOutput,
	onPrevious,
	onStartProcessing,
}: ExportStageProps) {
	const modeTitle =
		SEPARATION_MODES.find((item) => item.id === mode)?.title ?? 'None';

	const finalOutputDir =
		outputs.length > 0 ? getParentDirectory(outputs[0]) : '';
	const trackTitle =
		track?.name.replace(/\.(?:mp3|wav|flac|ogg|m4a|aac)$/i, '') ||
		getFileName(finalOutputDir);

	return (
		<section className="stage">
			<h2>4. Configure and export</h2>
			<div className="run-summary">
				<p>
					<strong>Source:</strong> {track?.name ?? 'None'}
				</p>
				<p>
					<strong>Separation:</strong> {modeTitle}
				</p>
			</div>
			<div className="tool-grid">
				<fieldset className="settings-card">
					<legend>Quality and performance</legend>
					<label className="settings-field">
						Profile
						<select
							value={profile}
							disabled={processing}
							onChange={(event) =>
								onProfileChange(
									event.target
										.value as AudioProcessRequest['profile'],
								)
							}
						>
							<option value="fast">Fast mode</option>
							<option value="precision">
								High-precision mode
							</option>
						</select>
					</label>
					<label className="checkbox-row">
						<input
							type="checkbox"
							checked={useGpu}
							onChange={(event) =>
								onUseGpuChange(event.target.checked)
							}
						/>
						Use GPU acceleration where supported
					</label>
					<p className="field-hint">
						CUDA and Apple Silicon are selected automatically when
						available. The selected Demucs models do not support
						DirectML.
					</p>
				</fieldset>
				<fieldset className="settings-card">
					<legend>Output</legend>
					<label className="settings-field">
						Audio format
						<select
							value={outputFormat}
							onChange={(event) =>
								onOutputFormatChange(
									event.target
										.value as AudioProcessRequest['outputFormat'],
								)
							}
						>
							<option value="wav24">WAV 24-bit</option>
							<option value="flac">FLAC</option>
							<option value="mp3">MP3 320 kbps</option>
						</select>
					</label>
					<div className="button-row">
						<button type="button" onClick={onChooseOutput}>
							Choose output folder
						</button>
						<span className="output-path">
							{outputDir || 'No folder selected'}
						</span>
					</div>
					<p className="field-hint">
						Separated files will be saved in a folder named after
						the track.
					</p>
				</fieldset>
			</div>
			{processing && (
				<div className="job-state">
					<h3>{progressStage}</h3>
					{progress == null ? (
						<progress aria-label="Processing progress" />
					) : (
						<progress value={progress} max={100} />
					)}
					<span>
						{progress == null
							? 'Working…'
							: `${Math.round(progress)}%`}
					</span>
				</div>
			)}
			{outputs.length > 0 && (
				<div className="success" role="status">
					<h3 className="export-complete-title">
						Export complete: {trackTitle}
					</h3>
					<div className="exported-files-grid">
						{outputs.map((output) => {
							const stemLabel = getStemLabel(
								output,
								finalOutputDir,
							);
							return (
								<button
									className="exported-file-card"
									type="button"
									key={output}
									aria-label={`Open ${stemLabel}`}
									onClick={() => onOpenFile(output)}
								>
									<span aria-hidden="true">
										{getStemIcon(stemLabel)}
									</span>
									<span className="exported-file-name">
										{stemLabel}
									</span>
								</button>
							);
						})}
						<button
							className="exported-file-card folder-action"
							type="button"
							onClick={() => onOpenOutput(outputs[0])}
						>
							<span
								className="material-symbols-rounded"
								aria-hidden="true"
							>
								📂
							</span>
							<span className="exported-file-name">Folder</span>
						</button>
					</div>
				</div>
			)}
			<div className="stage-nav">
				<button
					type="button"
					onClick={onPrevious}
					disabled={processing}
				>
					Previous
				</button>
				<button
					type="button"
					className="start"
					onClick={onStartProcessing}
					disabled={!track || !mode || !outputDir || processing}
				>
					{processing ? 'Processing…' : 'START'}
				</button>
			</div>
		</section>
	);
}
