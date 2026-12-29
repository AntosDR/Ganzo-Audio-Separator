import type { AudioModel } from '../../../shared/audio-contract';
import { formatBytes } from '../common/format';

export type ModelDownloadState = {
	model: AudioModel;
	requestId: string;
	percent: number | null;
	error: string;
};

type ModelDownloadDialogProps = {
	download: ModelDownloadState;
	onCancel: () => void;
	onRetry: () => void;
};

export function ModelDownloadDialog({
	download,
	onCancel,
	onRetry,
}: ModelDownloadDialogProps) {
	return (
		<div className="dialog-backdrop">
			<section
				className="dialog"
				role="dialog"
				aria-modal="true"
				aria-labelledby="download-title"
			>
				<h2 id="download-title">First-time model download</h2>
				<p>
					{download.model.name} is required before this option can be
					used.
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
						onClick={onCancel}
					>
						Cancel
					</button>
					{download.error && (
						<button type="button" onClick={onRetry}>
							Retry
						</button>
					)}
				</div>
			</section>
		</div>
	);
}
