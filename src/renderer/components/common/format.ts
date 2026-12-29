export const formatBytes = (size: number) => {
	if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
	if (size < 1024 ** 3) return `${(size / 1024 ** 2).toFixed(1)} MB`;
	return `${(size / 1024 ** 3).toFixed(2)} GB`;
};

export const formatDuration = (seconds: number | null) => {
	if (seconds == null || !Number.isFinite(seconds)) return 'Unknown';
	const minutes = Math.floor(seconds / 60);
	return `${minutes}:${Math.floor(seconds % 60)
		.toString()
		.padStart(2, '0')}`;
};
