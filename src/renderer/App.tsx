import { useCallback, useEffect, useRef, useState } from 'react';
import { Mousewheel } from 'swiper/modules';
import { Swiper, SwiperSlide } from 'swiper/react';
import type { Swiper as SwiperInstance } from 'swiper';
import 'swiper/css';
import type {
	AudioBackendEvent,
	AudioModel,
	AudioProcessRequest,
	AudioTrack,
	ModelStorage,
} from '../shared/audio-contract';
import { AppOverlay } from './components/common/AppOverlay';
import './App.css';

const STAGES = ['Source', 'Separation', 'Musician tools', 'Export'] as const;
const MODES: Array<{
	id: AudioProcessRequest['mode'];
	title: string;
	description: string;
}> = [
	{
		id: 'drumless',
		title: 'Drumless',
		description: 'Drums + the rest of the mix',
	},
	{
		id: 'guitarless',
		title: 'Guitarless',
		description: 'Guitar + the rest of the mix',
	},
	{
		id: 'bassless',
		title: 'Bassless',
		description: 'Bass + the rest of the mix',
	},
	{
		id: 'karaoke',
		title: 'Karaoke / Acapella',
		description: 'Vocals + instrumental',
	},
	{
		id: 'full',
		title: 'Full multi-stem',
		description: 'Vocals, drums, bass, guitar, piano and other',
	},
];

type DownloadState = {
	model: AudioModel;
	requestId: string;
	percent: number | null;
	error: string;
};

const formatBytes = (size: number) => {
	if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
	if (size < 1024 ** 3) return `${(size / 1024 ** 2).toFixed(1)} MB`;
	return `${(size / 1024 ** 3).toFixed(2)} GB`;
};

const formatDuration = (seconds: number | null) => {
	if (seconds == null || !Number.isFinite(seconds)) return 'Unknown';
	const minutes = Math.floor(seconds / 60);
	return `${minutes}:${Math.floor(seconds % 60)
		.toString()
		.padStart(2, '0')}`;
};

const errorMessage = (cause: unknown, fallback: string) =>
	cause instanceof Error ? cause.message : fallback;

/** Four-stage source-separation workflow, retaining the template's Swiper navigation. */
export default function App() {
	const verticalSwiper = useRef<SwiperInstance | null>(null);
	const inputSwiper = useRef<SwiperInstance | null>(null);
	const [stage, setStage] = useState(0);
	const [inputSlide, setInputSlide] = useState(0);
	const [track, setTrack] = useState<AudioTrack | null>(null);
	const [youtubeUrl, setYoutubeUrl] = useState('');
	const [loadingSource, setLoadingSource] = useState(false);
	const [mode, setMode] = useState<AudioProcessRequest['mode'] | null>(null);
	const [profile, setProfile] =
		useState<AudioProcessRequest['profile']>('fast');
	const [clickEnabled, setClickEnabled] = useState(false);
	const [clickMode, setClickMode] =
		useState<AudioProcessRequest['clickMode']>('dynamic');
	const [clickRouting, setClickRouting] =
		useState<AudioProcessRequest['clickRouting']>('separate');
	const [lyricsEnabled, setLyricsEnabled] = useState(false);
	const [lyricsFormat, setLyricsFormat] =
		useState<AudioProcessRequest['lyricsFormat']>('txt');
	const [lyricsLanguage, setLyricsLanguage] = useState('auto');
	const [useGpu, setUseGpu] = useState(true);
	const [outputDir, setOutputDir] = useState('');
	const [outputFormat, setOutputFormat] =
		useState<AudioProcessRequest['outputFormat']>('wav24');
	const [models, setModels] = useState<ModelStorage | null>(null);
	const [modelsLoading, setModelsLoading] = useState(false);
	const [modelsError, setModelsError] = useState('');
	const [download, setDownload] = useState<DownloadState | null>(null);
	const [showStorage, setShowStorage] = useState(false);
	const [processing, setProcessing] = useState(false);
	const [progress, setProgress] = useState<number | null>(null);
	const [progressStage, setProgressStage] = useState('');
	const [outputs, setOutputs] = useState<string[]>([]);
	const [error, setError] = useState('');
	const canAdvance = useCallback(
		(target: number) =>
			target <= stage ||
			(target === 1 && Boolean(track)) ||
			(target === 2 && Boolean(track && mode)) ||
			(target === 3 && Boolean(track && mode)),
		[stage, track, mode],
	);

	useEffect(() => {
		void refreshModels();
		const unsubscribe = window.audioApi?.onBackendEvent(
			(event: AudioBackendEvent) => {
				if (event.type === 'progress') {
					setProgress(event.percent ?? null);
					setProgressStage(event.stage ?? 'Processing');
				}
				if (
					event.type === 'model-download' &&
					event.requestId === download?.requestId &&
					event.status === 'progress'
				) {
					setDownload((current) =>
						current
							? { ...current, percent: event.percent ?? null }
							: current,
					);
				}
			},
		);
		return () => unsubscribe?.();
		// Sidecar event subscriptions are replaced when the active download changes.
	}, [download?.requestId]);

	useEffect(() => {
		const swiper = verticalSwiper.current;
		if (!swiper) return;
		swiper.allowSlideNext =
			!processing &&
			(stage > swiper.activeIndex || canAdvance(swiper.activeIndex + 1));
		swiper.allowSlidePrev = !processing;
		swiper.slideTo(stage);
	}, [stage, processing, canAdvance]);

	useEffect(() => {
		inputSwiper.current?.slideTo(inputSlide);
	}, [inputSlide]);

	async function refreshModels(
		showGlobalError = true,
	): Promise<ModelStorage | null> {
		setModelsLoading(true);
		setModelsError('');
		try {
			const result = await window.audioApi.getModels();
			setModels(result);
			return result;
		} catch (cause) {
			const message = errorMessage(
				cause,
				'Could not read the model cache.',
			);
			setModelsError(message);
			if (showGlobalError) setError(message);
			return null;
		} finally {
			setModelsLoading(false);
		}
	}

	async function downloadModel(modelId: string, onReady?: () => void) {
		setError('');
		const current = await refreshModels();
		const model = current?.models.find((item) => item.id === modelId);
		if (!model) {
			setError(`The required model "${modelId}" is not available.`);
			return;
		}
		if (model.installed) {
			onReady?.();
			return;
		}
		const requestId = `download-${crypto.randomUUID()}`;
		setDownload({ model, requestId, percent: null, error: '' });
		try {
			await window.audioApi.downloadModel(modelId, requestId);
			const updated = await refreshModels();
			const installed = updated?.models.some(
				(item) => item.id === modelId && item.installed,
			);
			if (!installed)
				throw new Error(
					'The model download finished without installing the model.',
				);
			setDownload(null);
			onReady?.();
		} catch (cause) {
			setDownload((currentDownload) =>
				currentDownload?.requestId === requestId
					? {
							...currentDownload,
							error: errorMessage(
								cause,
								'Model download failed.',
							),
						}
					: currentDownload,
			);
		}
	}

	async function cancelDownload() {
		if (!download) return;
		try {
			await window.audioApi.cancelModelDownload(download.requestId);
			setDownload(null);
			await refreshModels();
		} catch (cause) {
			setDownload((current) =>
				current
					? {
							...current,
							error: errorMessage(
								cause,
								'Could not cancel the download.',
							),
						}
					: current,
			);
		}
	}

	function modelForSelection(
		selectedMode: AudioProcessRequest['mode'],
		selectedProfile: AudioProcessRequest['profile'],
	) {
		return selectedMode === 'full' ||
			selectedMode === 'guitarless' ||
			selectedProfile === 'precision'
			? 'separation-precision'
			: 'separation-fast';
	}

	function chooseMode(nextMode: AudioProcessRequest['mode']) {
		downloadModel(modelForSelection(nextMode, profile), () => {
			setMode(nextMode);
			setStage(2);
		});
	}

	function changeProfile(nextProfile: AudioProcessRequest['profile']) {
		const required = [
			modelForSelection(mode ?? 'drumless', nextProfile),
			...(lyricsEnabled
				? [
						nextProfile === 'precision'
							? 'whisper-large-v3-turbo'
							: 'whisper-small',
					]
				: []),
		];
		const ensureNext = (index: number) => {
			if (index >= required.length) {
				setProfile(nextProfile);
				return;
			}
			downloadModel(required[index], () => ensureNext(index + 1));
		};
		ensureNext(0);
	}

	function toggleLyrics(enabled: boolean) {
		if (!enabled) {
			setLyricsEnabled(false);
			return;
		}
		downloadModel(
			profile === 'precision'
				? 'whisper-large-v3-turbo'
				: 'whisper-small',
			() => setLyricsEnabled(true),
		);
	}

	async function selectLocalAudio() {
		setError('');
		setLoadingSource(true);
		try {
			const selected = await window.audioApi.selectAudio();
			if (selected) {
				setTrack(selected);
				setInputSlide(1);
			}
		} catch (cause) {
			setError(
				errorMessage(cause, 'Could not open the selected audio file.'),
			);
		} finally {
			setLoadingSource(false);
		}
	}

	async function inspectDroppedAudio(file: File) {
		setError('');
		setLoadingSource(true);
		try {
			setTrack(await window.audioApi.inspectDroppedAudio(file));
			setInputSlide(1);
		} catch (cause) {
			setError(
				errorMessage(
					cause,
					'Could not inspect the dropped audio file.',
				),
			);
		} finally {
			setLoadingSource(false);
		}
	}

	async function fetchYouTube() {
		setError('');
		setLoadingSource(true);
		try {
			setTrack(await window.audioApi.fetchYouTube(youtubeUrl));
			setInputSlide(1);
		} catch (cause) {
			setError(
				errorMessage(cause, 'Could not fetch audio from YouTube.'),
			);
		} finally {
			setLoadingSource(false);
		}
	}

	async function chooseOutput() {
		setError('');
		try {
			const selected = await window.audioApi.chooseOutput();
			if (selected) setOutputDir(selected);
		} catch (cause) {
			setError(
				errorMessage(cause, 'Could not select the output folder.'),
			);
		}
	}

	async function startProcessing() {
		if (!track || !mode || !outputDir || processing) return;
		const requiredModels = [
			modelForSelection(mode, profile),
			...(lyricsEnabled
				? [
						profile === 'precision'
							? 'whisper-large-v3-turbo'
							: 'whisper-small',
					]
				: []),
		];
		const current = await refreshModels();
		const missing = requiredModels.find(
			(modelId) =>
				!current?.models.some(
					(item) => item.id === modelId && item.installed,
				),
		);
		if (missing) {
			await downloadModel(missing, () => void startProcessing());
			return;
		}

		setError('');
		setProcessing(true);
		setProgress(0);
		setProgressStage('Preparing audio');
		setOutputs([]);
		const request: AudioProcessRequest = {
			inputPath: track.path,
			outputDir,
			mode,
			profile,
			outputFormat,
			clickEnabled,
			clickMode,
			clickRouting,
			lyricsEnabled,
			lyricsFormat,
			lyricsLanguage: lyricsLanguage === 'auto' ? null : lyricsLanguage,
			useGpu,
		};
		try {
			const result = await window.audioApi.process(request);
			setOutputs(result.outputs);
			setProgress(100);
			setProgressStage('Complete');
		} catch (cause) {
			setError(errorMessage(cause, 'Audio processing failed.'));
		} finally {
			setProcessing(false);
		}
	}

	async function freeModelSpace() {
		if (
			!window.confirm(
				'Delete all cached AI models? This cannot be undone.',
			)
		)
			return;
		setError('');
		try {
			setModels(await window.audioApi.clearModels());
		} catch (cause) {
			setError(errorMessage(cause, 'Could not clear the model cache.'));
		}
	}

	return (
		<main className="ganzo-app">
			<AppOverlay stage={stage} stageNames={STAGES} />
			{stage === 0 && (
				<button
					className="settings-gear"
					type="button"
					aria-label="Open model storage settings"
					onClick={() => {
						setShowStorage(true);
						void refreshModels(false);
					}}
				>
					⚙
				</button>
			)}
			<div className="sr-only" role="status" aria-live="polite">
				{progressStage}
			</div>

			<Swiper
				className="primary-swiper"
				direction="vertical"
				slidesPerView={1}
				mousewheel={{
					enabled: !processing,
					forceToAxis: true,
					releaseOnEdges: true,
				}}
				modules={[Mousewheel]}
				allowTouchMove={!processing}
				allowSlideNext={!processing && canAdvance(stage + 1)}
				allowSlidePrev={!processing}
				onSwiper={(swiper) => (verticalSwiper.current = swiper)}
				onSlideChange={(swiper) => {
					if (canAdvance(swiper.activeIndex)) {
						setStage(swiper.activeIndex);
						swiper.allowSlideNext =
							!processing && canAdvance(swiper.activeIndex + 1);
					} else {
						swiper.slideTo(stage, 0);
					}
				}}
			>
				<SwiperSlide aria-hidden={stage !== 0} inert={stage !== 0}>
					<section className="stage">
						<h2>1. Choose your audio source</h2>
						<Swiper
							className="carousel"
							slidesPerView={1}
							onSwiper={(swiper) =>
								(inputSwiper.current = swiper)
							}
							onSlideChange={(swiper) =>
								setInputSlide(swiper.activeIndex)
							}
							allowTouchMove={Boolean(track)}
						>
							<SwiperSlide
								aria-hidden={inputSlide !== 0}
								inert={inputSlide !== 0}
							>
								<div
									className="drop-zone"
									onDragOver={(event) =>
										event.preventDefault()
									}
									onDrop={(event) => {
										event.preventDefault();
										const file =
											event.dataTransfer.files.item(0);
										if (file)
											void inspectDroppedAudio(file);
									}}
								>
									<strong>Open or drop an audio file</strong>
									<p>MP3, WAV, FLAC, OGG, M4A or AAC</p>
									<button
										className="primary"
										type="button"
										disabled={loadingSource}
										onClick={() => void selectLocalAudio()}
									>
										{loadingSource
											? 'Loading…'
											: 'Choose audio'}
									</button>
									<div className="youtube-source">
										<label htmlFor="youtube-url">
											Or paste a YouTube URL
										</label>
										<div className="button-row">
											<input
												id="youtube-url"
												type="url"
												value={youtubeUrl}
												onChange={(event) =>
													setYoutubeUrl(
														event.target.value,
													)
												}
												placeholder="https://www.youtube.com/watch?v=…"
											/>
											<button
												type="button"
												disabled={
													loadingSource ||
													!youtubeUrl.trim()
												}
												onClick={() =>
													void fetchYouTube()
												}
											>
												Fetch audio
											</button>
										</div>
									</div>
								</div>
							</SwiperSlide>
							<SwiperSlide
								aria-hidden={inputSlide !== 1}
								inert={inputSlide !== 1}
							>
								{track ? (
									<div className="media-review">
										{track.thumbnailUrl && (
											<img
												className="track-thumbnail"
												src={track.thumbnailUrl}
												alt=""
											/>
										)}
										<h3>{track.name}</h3>
										<dl>
											<div>
												<dt>Duration</dt>
												<dd>
													{formatDuration(
														track.durationSeconds,
													)}
												</dd>
											</div>
											<div>
												<dt>Sample rate</dt>
												<dd>
													{track.sampleRate
														? `${track.sampleRate} Hz`
														: 'Not available'}
												</dd>
											</div>
											<div>
												<dt>Bitrate / codec</dt>
												<dd>
													{[
														track.bitrate,
														track.codec,
													]
														.filter(Boolean)
														.join(' · ') ||
														'Not available'}
												</dd>
											</div>
											<div>
												<dt>File size</dt>
												<dd>
													{formatBytes(
														track.fileSizeBytes,
													)}
												</dd>
											</div>
										</dl>
										<div className="button-row">
											<button
												className="primary"
												type="button"
												onClick={() => setStage(1)}
											>
												Use this audio
											</button>
											<button
												type="button"
												onClick={() => {
													setTrack(null);
													setInputSlide(0);
												}}
											>
												Choose another
											</button>
										</div>
									</div>
								) : (
									<p>No audio selected.</p>
								)}
							</SwiperSlide>
						</Swiper>
						<div className="button-row stage-nav">
							<button
								type="button"
								onClick={() => inputSwiper.current?.slidePrev()}
								disabled={inputSlide === 0}
							>
								Previous view
							</button>
							<button
								type="button"
								onClick={() => inputSwiper.current?.slideNext()}
								disabled={!track || inputSlide === 1}
							>
								Track details
							</button>
						</div>
					</section>
				</SwiperSlide>

				<SwiperSlide aria-hidden={stage !== 1} inert={stage !== 1}>
					<section className="stage">
						<h2>2. Choose separation targets</h2>
						<p className="stage-description">
							Select a quick minus-one mix or export all available
							stems.
						</p>
						<div className="mode-grid">
							{MODES.map((item) => (
								<article
									className={`mode-card ${mode === item.id ? 'selected' : ''}`}
									key={item.id}
								>
									<h3>{item.title}</h3>
									<p>{item.description}</p>
									<button
										type="button"
										className={
											mode === item.id ? 'selected' : ''
										}
										onClick={() => chooseMode(item.id)}
									>
										{mode === item.id
											? 'Selected'
											: 'Choose'}
									</button>
								</article>
							))}
						</div>
						<div className="stage-nav">
							<button type="button" onClick={() => setStage(0)}>
								Previous
							</button>
						</div>
					</section>
				</SwiperSlide>

				<SwiperSlide aria-hidden={stage !== 2} inert={stage !== 2}>
					<section className="stage">
						<h2>3. Musician tools</h2>
						<div className="tool-grid">
							<fieldset className="settings-card">
								<legend>Click / metronome</legend>
								<label className="checkbox-row">
									<input
										type="checkbox"
										checked={clickEnabled}
										onChange={(event) =>
											setClickEnabled(
												event.target.checked,
											)
										}
									/>
									Generate a click track
								</label>
								<label className="settings-field">
									Mode
									<select
										value={clickMode}
										disabled={!clickEnabled}
										onChange={(event) =>
											setClickMode(
												event.target
													.value as AudioProcessRequest['clickMode'],
											)
										}
									>
										<option value="fixed">Fixed BPM</option>
										<option value="dynamic">
											Dynamic / groove
										</option>
									</select>
								</label>
								<label className="settings-field">
									Output routing
									<select
										value={clickRouting}
										disabled={!clickEnabled}
										onChange={(event) =>
											setClickRouting(
												event.target
													.value as AudioProcessRequest['clickRouting'],
											)
										}
									>
										<option value="separate">
											Export separate click track
										</option>
										<option value="mix">
											Mix click into output stems
										</option>
									</select>
								</label>
							</fieldset>
							<fieldset className="settings-card">
								<legend>Lyrics extraction</legend>
								<label className="checkbox-row">
									<input
										type="checkbox"
										checked={lyricsEnabled}
										onChange={(event) =>
											toggleLyrics(event.target.checked)
										}
									/>
									Transcribe isolated vocals
								</label>
								<label className="settings-field">
									Format
									<select
										value={lyricsFormat}
										disabled={!lyricsEnabled}
										onChange={(event) =>
											setLyricsFormat(
												event.target
													.value as AudioProcessRequest['lyricsFormat'],
											)
										}
									>
										<option value="txt">
											Plain text (.txt)
										</option>
										<option value="lrc">
											Synchronized lyrics (.lrc)
										</option>
									</select>
								</label>
								<label className="settings-field">
									Language
									<select
										value={lyricsLanguage}
										disabled={!lyricsEnabled}
										onChange={(event) =>
											setLyricsLanguage(
												event.target.value,
											)
										}
									>
										<option value="auto">
											Auto-detect
										</option>
										<option value="en">English</option>
										<option value="it">Italian</option>
										<option value="es">Spanish</option>
										<option value="fr">French</option>
										<option value="de">German</option>
									</select>
								</label>
							</fieldset>
							<div
								className="placeholder-card"
								aria-hidden="true"
							/>
						</div>
						<div className="stage-nav">
							<button type="button" onClick={() => setStage(1)}>
								Previous
							</button>
							<button
								type="button"
								className="primary"
								onClick={() => setStage(3)}
							>
								Continue
							</button>
						</div>
					</section>
				</SwiperSlide>

				<SwiperSlide aria-hidden={stage !== 3} inert={stage !== 3}>
					<section className="stage">
						<h2>4. Configure and export</h2>
						<div className="run-summary">
							<p>
								<strong>Source:</strong> {track?.name ?? 'None'}
							</p>
							<p>
								<strong>Separation:</strong>{' '}
								{MODES.find((item) => item.id === mode)
									?.title ?? 'None'}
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
											changeProfile(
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
											setUseGpu(event.target.checked)
										}
									/>
									Use GPU acceleration where supported
								</label>
								<p className="field-hint">
									CUDA and Apple Silicon are selected
									automatically when available. The selected
									Demucs models do not support DirectML.
								</p>
							</fieldset>
							<fieldset className="settings-card">
								<legend>Output</legend>
								<label className="settings-field">
									Audio format
									<select
										value={outputFormat}
										onChange={(event) =>
											setOutputFormat(
												event.target
													.value as AudioProcessRequest['outputFormat'],
											)
										}
									>
										<option value="wav24">
											WAV 24-bit
										</option>
										<option value="flac">FLAC</option>
										<option value="mp3">
											MP3 320 kbps
										</option>
									</select>
								</label>
								<div className="button-row">
									<button
										type="button"
										onClick={() => void chooseOutput()}
									>
										Choose output folder
									</button>
									<span className="output-path">
										{outputDir || 'No folder selected'}
									</span>
								</div>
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
								<h3>Export complete</h3>
								<ul>
									{outputs.map((output) => (
										<li key={output}>{output}</li>
									))}
								</ul>
								<button
									type="button"
									onClick={() =>
										void window.audioApi.revealOutput(
											outputs[0],
										)
									}
								>
									Open output folder
								</button>
							</div>
						)}
						<div className="stage-nav">
							<button
								type="button"
								onClick={() => setStage(2)}
								disabled={processing}
							>
								Previous
							</button>
							<button
								type="button"
								className="start"
								onClick={() => void startProcessing()}
								disabled={
									!track || !mode || !outputDir || processing
								}
							>
								{processing ? 'Processing…' : 'START'}
							</button>
						</div>
					</section>
				</SwiperSlide>
			</Swiper>

			{error && (
				<div className="alert global-alert" role="alert">
					{error}
				</div>
			)}

			{showStorage && (
				<div
					className="dialog-backdrop"
					role="presentation"
					onMouseDown={(event) => {
						if (event.target === event.currentTarget)
							setShowStorage(false);
					}}
				>
					<section
						className="dialog storage-dialog"
						role="dialog"
						aria-modal="true"
						aria-labelledby="storage-title"
					>
						<button
							className="dialog-close"
							type="button"
							aria-label="Close storage manager"
							onClick={() => setShowStorage(false)}
						>
							×
						</button>
						<h2 id="storage-title">Model storage</h2>
						<p>
							Models are stored in the application cache. The
							location is fixed.
						</p>
						<code className="model-directory">
							{modelsLoading
								? 'Loading…'
								: (models?.directory ?? 'Unavailable')}
						</code>
						{modelsLoading && (
							<p role="status">Loading model storage…</p>
						)}
						{modelsError && (
							<div className="alert" role="alert">
								{modelsError}
								<button
									type="button"
									disabled={modelsLoading}
									onClick={() => void refreshModels(false)}
								>
									Retry
								</button>
							</div>
						)}
						<ul className="model-list">
							{models?.models.map((item) => (
								<li key={item.id}>
									<span>
										{item.name}
										<small>
											{item.installed
												? 'Downloaded'
												: `Approx. ${formatBytes(item.expectedBytes)}`}
										</small>
									</span>
									<strong>
										{item.installed
											? formatBytes(item.sizeBytes)
											: 'Not downloaded'}
									</strong>
								</li>
							))}
						</ul>
						<p className="storage-total">
							Total: {formatBytes(models?.totalBytes ?? 0)}
						</p>
						<button
							className="danger-text"
							type="button"
							disabled={!models?.totalBytes}
							onClick={() => void freeModelSpace()}
						>
							Free Up Space
						</button>
					</section>
				</div>
			)}

			{download && (
				<div className="dialog-backdrop">
					<section
						className="dialog"
						role="dialog"
						aria-modal="true"
						aria-labelledby="download-title"
					>
						<h2 id="download-title">First-time model download</h2>
						<p>
							{download.model.name} is required before this option
							can be used.
						</p>
						<p>
							Approximate download:{' '}
							{formatBytes(download.model.expectedBytes)}
						</p>
						{download.percent == null ? (
							<progress aria-label="Model download progress" />
						) : (
							<progress value={download.percent} max={100} />
						)}
						{download.error && (
							<div className="alert" role="alert">
								{download.error}
							</div>
						)}
						<div className="button-row">
							<button
								type="button"
								className="danger-text"
								onClick={() => void cancelDownload()}
							>
								Cancel
							</button>
							{download.error && (
								<button
									type="button"
									onClick={() =>
										void downloadModel(download.model.id)
									}
								>
									Retry
								</button>
							)}
						</div>
					</section>
				</div>
			)}
		</main>
	);
}
