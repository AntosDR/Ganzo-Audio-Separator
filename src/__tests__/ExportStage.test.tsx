import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { ExportStage } from '../renderer/components/stages/ExportStage';

describe('ExportStage results', () => {
	it('shows the final folder and opens output files without displaying full paths', () => {
		const outputs = [
			'C:\\Ganzo\\Exports\\Track Name\\Track Name-vocals.wav',
			'C:\\Ganzo\\Exports\\Track Name\\Track Name-instrumental.wav',
		];
		const onOpenFile = jest.fn();
		const onOpenOutput = jest.fn();

		render(
			<ExportStage
				track={null}
				mode="drumless"
				profile="fast"
				useGpu
				outputFormat="wav24"
				outputDir="C:\\Ganzo\\Exports"
				processing={false}
				progress={100}
				progressStage=""
				outputs={outputs}
				onProfileChange={jest.fn()}
				onUseGpuChange={jest.fn()}
				onOutputFormatChange={jest.fn()}
				onChooseOutput={jest.fn()}
				onOpenFile={onOpenFile}
				onOpenOutput={onOpenOutput}
				onPrevious={jest.fn()}
				onStartProcessing={jest.fn()}
			/>,
		);

		expect(
			screen.getByRole('heading', {
				name: 'Export complete: Track Name',
			}),
		).toBeInTheDocument();
		expect(screen.getByText('Vocals')).toBeInTheDocument();
		expect(screen.getByText('Instrumental')).toBeInTheDocument();
		expect(screen.queryByText(outputs[0])).not.toBeInTheDocument();

		fireEvent.click(screen.getByRole('button', { name: 'Open Vocals' }));
		expect(onOpenFile).toHaveBeenCalledWith(outputs[0]);

		fireEvent.click(screen.getByRole('button', { name: 'Folder' }));
		expect(onOpenOutput).toHaveBeenCalledWith(outputs[0]);
	});
});
