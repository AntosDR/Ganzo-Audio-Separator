import type { AudioProcessRequest } from '../../../shared/audio-contract';

type MusicianToolsStageProps = {
	clickEnabled: boolean;
	clickMode: AudioProcessRequest['clickMode'];
	clickRouting: AudioProcessRequest['clickRouting'];
	lyricsEnabled: boolean;
	lyricsFormat: AudioProcessRequest['lyricsFormat'];
	lyricsLanguage: string;
	onClickEnabledChange: (enabled: boolean) => void;
	onClickModeChange: (mode: AudioProcessRequest['clickMode']) => void;
	onClickRoutingChange: (
		routing: AudioProcessRequest['clickRouting'],
	) => void;
	onLyricsEnabledChange: (enabled: boolean) => void;
	onLyricsFormatChange: (format: AudioProcessRequest['lyricsFormat']) => void;
	onLyricsLanguageChange: (language: string) => void;
	onPrevious: () => void;
	onContinue: () => void;
};

export function MusicianToolsStage({
	clickEnabled,
	clickMode,
	clickRouting,
	lyricsEnabled,
	lyricsFormat,
	lyricsLanguage,
	onClickEnabledChange,
	onClickModeChange,
	onClickRoutingChange,
	onLyricsEnabledChange,
	onLyricsFormatChange,
	onLyricsLanguageChange,
	onPrevious,
	onContinue,
}: MusicianToolsStageProps) {
	return (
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
								onClickEnabledChange(event.target.checked)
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
								onClickModeChange(
									event.target
										.value as AudioProcessRequest['clickMode'],
								)
							}
						>
							<option value="fixed">Fixed BPM</option>
							<option value="dynamic">Dynamic / groove</option>
						</select>
					</label>
					<label className="settings-field">
						Output routing
						<select
							value={clickRouting}
							disabled={!clickEnabled}
							onChange={(event) =>
								onClickRoutingChange(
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
								onLyricsEnabledChange(event.target.checked)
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
								onLyricsFormatChange(
									event.target
										.value as AudioProcessRequest['lyricsFormat'],
								)
							}
						>
							<option value="txt">Plain text (.txt)</option>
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
								onLyricsLanguageChange(event.target.value)
							}
						>
							<option value="auto">Auto-detect</option>
							<option value="en">English</option>
							<option value="it">Italian</option>
							<option value="es">Spanish</option>
							<option value="fr">French</option>
							<option value="de">German</option>
						</select>
					</label>
				</fieldset>
				<div className="placeholder-card" aria-hidden="true" />
			</div>
			<div className="stage-nav">
				<button type="button" onClick={onPrevious}>
					Previous
				</button>
				<button type="button" className="primary" onClick={onContinue}>
					Continue
				</button>
			</div>
		</section>
	);
}
