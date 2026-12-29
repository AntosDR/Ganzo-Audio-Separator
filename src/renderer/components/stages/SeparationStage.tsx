import type { AudioProcessRequest } from '../../../shared/audio-contract';
import { SEPARATION_MODES } from './separation-modes';

type SeparationStageProps = {
	mode: AudioProcessRequest['mode'] | null;
	onChooseMode: (mode: AudioProcessRequest['mode']) => void;
	onPrevious: () => void;
};

export function SeparationStage({
	mode,
	onChooseMode,
	onPrevious,
}: SeparationStageProps) {
	return (
		<section className="stage">
			<h2>2. Choose separation targets</h2>
			<p className="stage-description">
				Select a quick minus-one mix or export all available stems.
			</p>
			<div className="mode-grid">
				{SEPARATION_MODES.map((item) => (
					<article
						className={`mode-card ${mode === item.id ? 'selected' : ''}`}
						key={item.id}
					>
						<h3>{item.title}</h3>
						<p>{item.description}</p>
						<button
							type="button"
							className={mode === item.id ? 'selected' : ''}
							onClick={() => onChooseMode(item.id)}
						>
							{mode === item.id ? 'Selected' : 'Choose'}
						</button>
					</article>
				))}
			</div>
			<div className="stage-nav">
				<button type="button" onClick={onPrevious}>
					Previous
				</button>
			</div>
		</section>
	);
}
