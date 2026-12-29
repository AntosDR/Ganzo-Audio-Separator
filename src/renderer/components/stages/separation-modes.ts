import type { AudioProcessRequest } from '../../../shared/audio-contract';

export const SEPARATION_MODES: Array<{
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
