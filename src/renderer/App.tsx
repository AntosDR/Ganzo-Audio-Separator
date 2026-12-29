import { useCallback, useEffect, useRef, useState } from 'react';
import { Mousewheel } from 'swiper/modules';
import { Swiper, SwiperSlide } from 'swiper/react';
import type { Swiper as SwiperInstance } from 'swiper';
import 'swiper/css';
import type {
	AudioBackendEvent,
	AudioProcessRequest,
	AudioTrack,
	ModelStorage,
} from '../shared/audio-contract';
import { AppOverlay } from './components/common/AppOverlay';
import {
	ModelDownloadDialog,
	type ModelDownloadState,
} from './components/dialogs/ModelDownloadDialog';
import { ModelStorageDialog } from './components/dialogs/ModelStorageDialog';
import { ExportStage } from './components/stages/ExportStage';
import { MusicianToolsStage } from './components/stages/MusicianToolsStage';
import { SeparationStage } from './components/stages/SeparationStage';
import { SourceSelectionStage } from './components/stages/SourceSelectionStage';
import './App.css';

const STAGES = ['Source', 'Separation', 'Musician tools', 'Export'] as const;

/** Four-stage source-separation workflow, retaining the template's Swiper navigation. */
export default function App() {
	const verticalSwiper = useRef<SwiperInstance | null>(null);
	const [stage, setStage] = useState(0);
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
	const [download, setDownload] = useState<ModelDownloadState | null>(null);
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
	const refreshModels = useCallback(async (showGlobalError = true) => {
		setModelsLoading(true);
		setModelsError('');
		try {
			const result = await window.audioApi.getModels();
			setModels(result);
			return result;
		} catch {
			const message =
				"Couldn't load the model library. Please try again.";
			setModelsError(message);
			if (showGlobalError) setError(message);
			return null;
		} finally {
			setModelsLoading(false);
		}
	}, []);

	useEffect(() => {
		const initialModelLoad = window.setTimeout(() => {
			void refreshModels();
		}, 0);
		const unsubscribe = window.audioApi?.onBackendEvent(
			(event: AudioBackendEvent) => {
				if (event.type === 'progress') {
					setProgress(event.percent ?? null);
					setProgressStage(
						event.stage ?? 'The sound crew is warming up...',
					);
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
		return () => {
			window.clearTimeout(initialModelLoad);
			unsubscribe?.();
		};
		// Sidecar event subscriptions are replaced when the active download changes.
	}, [download?.requestId, refreshModels]);

	useEffect(() => {
		const swiper = verticalSwiper.current;
		if (!swiper) return;
		swiper.allowSlideNext =
			!processing &&
			(stage > swiper.activeIndex || canAdvance(swiper.activeIndex + 1));
		swiper.allowSlidePrev = !processing;
		swiper.slideTo(stage);
	}, [stage, canAdvance, processing]);

	const modelForSelection = (
		selectedMode: AudioProcessRequest['mode'],
		selectedProfile: AudioProcessRequest['profile'],
	) =>
		selectedMode === 'full' ||
		selectedMode === 'guitarless' ||
		selectedProfile === 'precision'
			? 'separation-precision'
			: 'separation-fast';

	const downloadModel = async (modelId: string, onReady?: () => void) => {
		setError('');
		const current = await refreshModels();
		const model = current?.models.find((item) => item.id === modelId);
		if (!model) {
			setError(`The required model "${modelId}" is not available.`);
			return;
		}
		if (model.installed) {
			setDownload(null);
			onReady?.();
			return;
		}
		const requestId = `download-${crypto.randomUUID()}`;
		setDownload({ model, requestId, percent: null, error: '' });
		try {
			await window.audioApi.downloadModel(modelId, requestId);
			const updated = await refreshModels();
			if (
				!updated?.models.some(
					(item) => item.id === modelId && item.installed,
				)
			) {
				throw new Error(
					'The model download finished without installing the model.',
				);
			}
			setDownload(null);
			onReady?.();
		} catch {
			setDownload((currentDownload) =>
				currentDownload?.requestId === requestId
					? {
							...currentDownload,
							error: 'The model download hit a snag. Check your connection and try again.',
						}
					: currentDownload,
			);
		}
	};

	const selectLocalAudio = async () => {
		setError('');
		setLoadingSource(true);
		try {
			const selected = await window.audioApi.selectAudio();
			if (selected) {
				setTrack(selected);
				setStage(0);
			}
		} catch {
			setError(
				"Couldn't read that audio file. Try another supported file.",
			);
		} finally {
			setLoadingSource(false);
		}
	};

	const inspectDroppedAudio = async (file: File) => {
		setError('');
		setLoadingSource(true);
		try {
			setTrack(await window.audioApi.inspectDroppedAudio(file));
			setStage(0);
		} catch {
			setError(
				"Couldn't read that audio file. Try another supported file.",
			);
		} finally {
			setLoadingSource(false);
		}
	};

	const fetchYouTube = async () => {
		if (!youtubeUrl.trim()) return;
		setLoadingSource(true);
		setError('');
		try {
			setTrack(await window.audioApi.fetchYouTube(youtubeUrl));
			setStage(0);
		} catch {
			setError(
				"We couldn't fetch that YouTube audio. Check the link and try again.",
			);
		} finally {
			setLoadingSource(false);
		}
	};

	const chooseMode = (nextMode: AudioProcessRequest['mode']) => {
		void downloadModel(modelForSelection(nextMode, profile), () => {
			setMode(nextMode);
			setStage(2);
		});
	};

	const changeProfile = (nextProfile: AudioProcessRequest['profile']) => {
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
			void downloadModel(required[index], () => ensureNext(index + 1));
		};
		ensureNext(0);
	};

	const toggleLyrics = (enabled: boolean) => {
		if (!enabled) {
			setLyricsEnabled(false);
			return;
		}
		void downloadModel(
			profile === 'precision'
				? 'whisper-large-v3-turbo'
				: 'whisper-small',
			() => setLyricsEnabled(true),
		);
	};

	const cancelDownload = async () => {
		if (!download) return;
		try {
			await window.audioApi.cancelModelDownload(download.requestId);
			setDownload(null);
			await refreshModels();
		} catch {
			setDownload((current) =>
				current
					? {
							...current,
							error: "Couldn't cancel the download. Please try again.",
						}
					: current,
			);
		}
	};

	const freeModelSpace = async () => {
		if (
			!window.confirm(
				'Delete all cached AI models? This cannot be undone.',
			)
		)
			return;
		setError('');
		try {
			setModels(await window.audioApi.clearModels());
		} catch {
			setError("Couldn't clear the model cache. Please try again.");
		}
	};

	const chooseOutput = async () => {
		setError('');
		try {
			const selected = await window.audioApi.chooseOutput();
			if (selected) setOutputDir(selected);
		} catch {
			setError(
				"Couldn't open the output-folder picker. Please try again.",
			);
		}
	};

	const startProcessing = async () => {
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
		setProgressStage('The sound crew is warming up...');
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
			setProgressStage('Your tracks are ready to take a bow!');
		} catch {
			setError(
				'Something went wrong while working on this track. Please try again.',
			);
		} finally {
			setProcessing(false);
		}
	};

	const openOutput = async (path: string) => {
		try {
			await window.audioApi.revealOutput(path);
		} catch {
			setError(
				"Couldn't open that output file. It may have been moved or deleted.",
			);
		}
	};

	const openOutputFile = async (path: string) => {
		try {
			await window.audioApi.openOutputFile(path);
		} catch {
			setError(
				"Couldn't open this file in the default app. Please try again.",
			);
		}
	};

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
					<SourceSelectionStage
						track={track}
						youtubeUrl={youtubeUrl}
						loading={loadingSource}
						onYoutubeUrlChange={setYoutubeUrl}
						onSelectAudio={() => void selectLocalAudio()}
						onInspectDroppedAudio={(file) =>
							void inspectDroppedAudio(file)
						}
						onFetchYouTube={() => void fetchYouTube()}
						onUseAudio={() => setStage(1)}
						onChooseAnother={() => setTrack(null)}
					/>
				</SwiperSlide>
				<SwiperSlide aria-hidden={stage !== 1} inert={stage !== 1}>
					<SeparationStage
						mode={mode}
						onChooseMode={chooseMode}
						onPrevious={() => setStage(0)}
					/>
				</SwiperSlide>
				<SwiperSlide aria-hidden={stage !== 2} inert={stage !== 2}>
					<MusicianToolsStage
						clickEnabled={clickEnabled}
						clickMode={clickMode}
						clickRouting={clickRouting}
						lyricsEnabled={lyricsEnabled}
						lyricsFormat={lyricsFormat}
						lyricsLanguage={lyricsLanguage}
						onClickEnabledChange={setClickEnabled}
						onClickModeChange={setClickMode}
						onClickRoutingChange={setClickRouting}
						onLyricsEnabledChange={toggleLyrics}
						onLyricsFormatChange={setLyricsFormat}
						onLyricsLanguageChange={setLyricsLanguage}
						onPrevious={() => setStage(1)}
						onContinue={() => setStage(3)}
					/>
				</SwiperSlide>
				<SwiperSlide aria-hidden={stage !== 3} inert={stage !== 3}>
					<ExportStage
						track={track}
						mode={mode}
						profile={profile}
						useGpu={useGpu}
						outputFormat={outputFormat}
						outputDir={outputDir}
						processing={processing}
						progress={progress}
						progressStage={progressStage}
						outputs={outputs}
						onProfileChange={changeProfile}
						onUseGpuChange={setUseGpu}
						onOutputFormatChange={setOutputFormat}
						onChooseOutput={() => void chooseOutput()}
						onOpenFile={(path) => void openOutputFile(path)}
						onOpenOutput={(path) => void openOutput(path)}
						onPrevious={() => {
							setStage(2);
							setOutputs([]);
						}}
						onStartProcessing={() => void startProcessing()}
					/>
				</SwiperSlide>
			</Swiper>

			{error && (
				<div className="alert global-alert" role="alert">
					{error}
				</div>
			)}

			{showStorage && (
				<ModelStorageDialog
					models={models}
					loading={modelsLoading}
					error={modelsError}
					onClose={() => setShowStorage(false)}
					onRetry={() => void refreshModels(false)}
					onFreeSpace={() => void freeModelSpace()}
				/>
			)}

			{download && (
				<ModelDownloadDialog
					download={download}
					onCancel={() => void cancelDownload()}
					onRetry={() => void downloadModel(download.model.id)}
				/>
			)}
		</main>
	);
}
