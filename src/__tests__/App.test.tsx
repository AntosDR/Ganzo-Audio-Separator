import '@testing-library/jest-dom';
import {
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import App from '../renderer/App';

jest.mock('swiper/react', () => {
	const React = require('react');
	function Swiper({
		children,
		onSwiper,
		onSlideChange,
		direction: _direction,
		mousewheel: _mousewheel,
		modules: _modules,
		slidesPerView: _slidesPerView,
		allowTouchMove: _allowTouchMove,
		allowSlidePrev: _allowSlidePrev,
		allowSlideNext: _allowSlideNext,
		...props
	}: {
		children: ReactNode;
		onSwiper?: (swiper: {
			activeIndex: number;
			slideTo: (index: number) => void;
			slideNext: () => void;
			slidePrev: () => void;
		}) => void;
		onSlideChange?: (swiper: { activeIndex: number }) => void;
		direction?: string;
		mousewheel?: unknown;
		modules?: unknown[];
		slidesPerView?: number;
		allowTouchMove?: boolean;
		allowSlidePrev?: boolean;
		allowSlideNext?: boolean;
	}) {
		void [
			_direction,
			_mousewheel,
			_modules,
			_slidesPerView,
			_allowTouchMove,
			_allowSlidePrev,
			_allowSlideNext,
		];
		const [activeIndex, setActiveIndex] = React.useState(0);
		const current = React.useRef(0);
		const callback = React.useRef(onSlideChange);
		const swiperCallback = React.useRef(onSwiper);
		callback.current = onSlideChange;
		swiperCallback.current = onSwiper;
		const update = (index: number) => {
			current.current = index;
			setActiveIndex(index);
			callback.current?.({ activeIndex: index });
		};
		const api = React.useMemo(
			() => ({
				get activeIndex() {
					return current.current;
				},
				slideTo: update,
				slideNext: () => update(current.current + 1),
				slidePrev: () => update(Math.max(0, current.current - 1)),
			}),
			[],
		);
		React.useEffect(() => {
			swiperCallback.current?.(api);
		}, [api]);
		return React.createElement(
			'div',
			{ ...props, 'data-active-index': activeIndex },
			children,
		);
	}
	function SwiperSlide({ children, ...props }: { children: ReactNode }) {
		return React.createElement('div', props, children);
	}
	return { Swiper, SwiperSlide };
});
jest.mock('swiper/modules', () => ({ Mousewheel: {} }));
jest.mock('swiper/css', () => ({}));

const track = {
	path: '/tmp/song.wav',
	name: 'song.wav',
	durationSeconds: 125,
	sampleRate: 44100,
	bitrate: '1411 kb/s',
	codec: 'pcm_s16le',
	fileSizeBytes: 2_000_000,
};

const modelIds = [
	'separation-fast',
	'separation-precision',
	'whisper-small',
	'whisper-large-v3-turbo',
];
let installedModels: Set<string>;

const api = {
	selectAudio: jest.fn(),
	inspectDroppedAudio: jest.fn(),
	fetchYouTube: jest.fn(),
	chooseOutput: jest.fn(),
	getModels: jest.fn(),
	downloadModel: jest.fn(),
	cancelModelDownload: jest.fn(),
	clearModels: jest.fn(),
	process: jest.fn(),
	revealOutput: jest.fn(),
	onBackendEvent: jest.fn(() => () => {}),
};

function modelStorage() {
	return {
		directory: '/home/user/.config/Ganzo Audio Separator/models',
		models: modelIds.map((id) => ({
			id,
			name: id,
			sizeBytes: installedModels.has(id) ? 1024 : 0,
			expectedBytes: 100_000_000,
			installed: installedModels.has(id),
		})),
		totalBytes: installedModels.size * 1024,
	};
}

beforeEach(() => {
	jest.clearAllMocks();
	installedModels = new Set();
	api.getModels.mockImplementation(async () => modelStorage());
	api.selectAudio.mockResolvedValue(track);
	api.downloadModel.mockImplementation(async (id: string) => {
		installedModels.add(id);
	});
	api.cancelModelDownload.mockResolvedValue({ cancelled: true });
	api.chooseOutput.mockResolvedValue('/tmp/ganzo-output');
	api.process.mockResolvedValue({
		outputs: ['/tmp/ganzo-output/song-Drums.wav'],
	});
	Object.defineProperty(window, 'audioApi', {
		configurable: true,
		value: api,
	});
});

async function loadTrackAndOpenSeparation() {
	render(<App />);
	fireEvent.click(screen.getByRole('button', { name: 'Choose audio' }));
	await screen.findByRole('heading', { name: 'song.wav' });
	expect(screen.getByText('2:05')).toBeInTheDocument();
	expect(screen.getByText('44100 Hz')).toBeInTheDocument();
	fireEvent.click(screen.getByRole('button', { name: 'Use this audio' }));
	await screen.findByRole('heading', {
		name: '2. Choose separation targets',
	});
}

describe('Ganzo Audio Separator workflow', () => {
	it('renders the four-stage workflow and reads model storage', async () => {
		render(<App />);

		expect(
			screen.getByRole('heading', { name: 'Ganzo Audio Separator' }),
		).toBeInTheDocument();
		expect(
			screen.getByRole('heading', {
				name: '1. Choose your audio source',
			}),
		).toBeInTheDocument();
		expect(
			screen.getByRole('button', { name: 'Open model storage settings' }),
		).toBeInTheDocument();
		await waitFor(() => expect(api.getModels).toHaveBeenCalled());
	});

	it('refreshes model storage when opened and shows load failures with a retry option', async () => {
		render(<App />);
		await waitFor(() => expect(api.getModels).toHaveBeenCalledTimes(1));
		api.getModels.mockRejectedValueOnce(new Error('Sidecar unavailable.'));

		fireEvent.click(
			screen.getByRole('button', {
				name: 'Open model storage settings',
			}),
		);

		expect(await screen.findByRole('alert')).toHaveTextContent(
			'Sidecar unavailable.',
		);
		expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();
		expect(api.getModels).toHaveBeenCalledTimes(2);
	});

	it('downloads the required model before committing a separation mode', async () => {
		await loadTrackAndOpenSeparation();

		const card = screen
			.getByRole('heading', { name: 'Drumless' })
			.closest('article');
		fireEvent.click(within(card!).getByRole('button', { name: 'Choose' }));

		await screen.findByRole('heading', { name: '3. Musician tools' });
		expect(api.downloadModel).toHaveBeenCalledWith(
			'separation-fast',
			expect.stringMatching(/^download-/),
		);
	});

	it('does not commit the mode when the model download is cancelled', async () => {
		await loadTrackAndOpenSeparation();
		let rejectDownload!: (reason: Error) => void;
		api.downloadModel.mockImplementation(
			() =>
				new Promise((_resolve, reject) => {
					rejectDownload = reject;
				}),
		);

		const card = screen
			.getByRole('heading', { name: 'Drumless' })
			.closest('article');
		fireEvent.click(within(card!).getByRole('button', { name: 'Choose' }));
		await screen.findByRole('heading', {
			name: 'First-time model download',
		});
		fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		rejectDownload(new Error('Download cancelled.'));

		await waitFor(() =>
			expect(
				screen.queryByRole('heading', {
					name: 'First-time model download',
				}),
			).not.toBeInTheDocument(),
		);
		expect(
			screen.queryByRole('heading', { name: '3. Musician tools' }),
		).not.toBeInTheDocument();
		expect(api.cancelModelDownload).toHaveBeenCalledWith(
			expect.stringMatching(/^download-/),
		);
	});
});
