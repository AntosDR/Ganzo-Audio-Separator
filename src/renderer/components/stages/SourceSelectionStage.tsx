import { useEffect, useRef, useState } from 'react';
import { Swiper, SwiperSlide } from 'swiper/react';
import type { Swiper as SwiperInstance } from 'swiper';
import type { AudioTrack } from '../../../shared/audio-contract';
import { formatBytes, formatDuration } from '../common/format';

type SourceSelectionStageProps = {
	track: AudioTrack | null;
	youtubeUrl: string;
	loading: boolean;
	onYoutubeUrlChange: (value: string) => void;
	onSelectAudio: () => void;
	onInspectDroppedAudio: (file: File) => void;
	onFetchYouTube: () => void;
	onUseAudio: () => void;
	onChooseAnother: () => void;
};

export function SourceSelectionStage({
	track,
	youtubeUrl,
	loading,
	onYoutubeUrlChange,
	onSelectAudio,
	onInspectDroppedAudio,
	onFetchYouTube,
	onUseAudio,
	onChooseAnother,
}: SourceSelectionStageProps) {
	const inputSwiper = useRef<SwiperInstance | null>(null);
	const [inputSlide, setInputSlide] = useState(0);

	useEffect(() => {
		inputSwiper.current?.slideTo(track ? 1 : 0);
	}, [track]);

	useEffect(() => {
		inputSwiper.current?.slideTo(inputSlide);
	}, [inputSlide]);

	return (
		<section className="stage">
			<h2>1. Choose your audio source</h2>
			<Swiper
				className="carousel"
				slidesPerView={1}
				onSwiper={(swiper) => (inputSwiper.current = swiper)}
				onSlideChange={(swiper) => setInputSlide(swiper.activeIndex)}
				allowTouchMove={Boolean(track)}
			>
				<SwiperSlide
					aria-hidden={inputSlide !== 0}
					inert={inputSlide !== 0}
				>
					<div
						className="drop-zone"
						onDragOver={(event) => event.preventDefault()}
						onDrop={(event) => {
							event.preventDefault();
							const file = event.dataTransfer.files.item(0);
							if (file) onInspectDroppedAudio(file);
						}}
					>
						<strong>Open or drop an audio file</strong>
						<p>MP3, WAV, FLAC, OGG, M4A or AAC</p>
						<button
							className="primary"
							type="button"
							disabled={loading}
							onClick={onSelectAudio}
						>
							{loading ? 'Loading…' : 'Choose audio'}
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
										onYoutubeUrlChange(event.target.value)
									}
									placeholder="https://www.youtube.com/watch?v=…"
								/>
								<button
									type="button"
									disabled={loading || !youtubeUrl.trim()}
									onClick={onFetchYouTube}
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
										{formatDuration(track.durationSeconds)}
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
										{[track.bitrate, track.codec]
											.filter(Boolean)
											.join(' · ') || 'Not available'}
									</dd>
								</div>
								<div>
									<dt>File size</dt>
									<dd>{formatBytes(track.fileSizeBytes)}</dd>
								</div>
							</dl>
							<div className="button-row">
								<button
									className="primary"
									type="button"
									onClick={onUseAudio}
								>
									Use this audio
								</button>
								<button type="button" onClick={onChooseAnother}>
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
	);
}
