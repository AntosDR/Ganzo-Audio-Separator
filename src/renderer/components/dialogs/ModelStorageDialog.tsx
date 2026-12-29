import type { ModelStorage } from '../../../shared/audio-contract';
import { formatBytes } from '../common/format';

type ModelStorageDialogProps = {
	models: ModelStorage | null;
	loading: boolean;
	error: string;
	onClose: () => void;
	onRetry: () => void;
	onFreeSpace: () => void;
};

export function ModelStorageDialog({
	models,
	loading,
	error,
	onClose,
	onRetry,
	onFreeSpace,
}: ModelStorageDialogProps) {
	return (
		<div
			className="dialog-backdrop"
			role="presentation"
			onMouseDown={(event) => {
				if (event.target === event.currentTarget) onClose();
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
					onClick={onClose}
				>
					×
				</button>
				<h2 id="storage-title">Model storage</h2>
				<p>
					Models are stored in the application cache. The location is
					fixed.
				</p>
				<code className="model-directory">
					{loading
						? 'Loading…'
						: (models?.directory ?? 'Unavailable')}
				</code>
				{loading && <p role="status">Loading model storage…</p>}
				{error && (
					<div className="alert" role="alert">
						{error}
						<button
							type="button"
							disabled={loading}
							onClick={onRetry}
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
					onClick={onFreeSpace}
				>
					Free Up Space
				</button>
			</section>
		</div>
	);
}
