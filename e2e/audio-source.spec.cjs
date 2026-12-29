const { test, expect } = require('playwright/test');
const fs = require('node:fs/promises');
const path = require('node:path');
const { launchGanzo } = require('./support/electron-app.cjs');

const separationStage = "I'm dancing through the voices and instruments...";
const activateButton = (page, name) =>
	page.getByRole('button', { name }).evaluate((button) => button.click());

test('selects a local audio file and reviews its metadata', async () => {
	const ganzo = await launchGanzo();
	try {
		await ganzo.page.getByRole('button', { name: 'Choose audio' }).click();
		await expect(
			ganzo.page.getByRole('heading', { name: 'fixture.wav' }),
		).toBeVisible();
		await expect(ganzo.page.locator('.media-review')).toContainText('0:02');
		await expect(ganzo.page.locator('.media-review')).toContainText(
			'44100 Hz',
		);
		await expect(
			ganzo.page.getByRole('button', { name: 'Use this audio' }),
		).toBeVisible();
	} finally {
		await ganzo.close();
	}
});

test('advances to separation options after using the selected audio', async () => {
	const ganzo = await launchGanzo();
	try {
		await ganzo.page.getByRole('button', { name: 'Choose audio' }).click();
		await expect(
			ganzo.page.getByRole('heading', { name: 'fixture.wav' }),
		).toBeVisible();
		await activateButton(ganzo.page, 'Use this audio');
		const activeSlide = ganzo.page.locator(
			'.primary-swiper .swiper-slide-active',
		);
		await expect(
			activeSlide.getByRole('heading', {
				name: '2. Choose separation targets',
			}),
		).toBeVisible();
		await ganzo.page
			.locator('.primary-swiper')
			.evaluate((element) => element.swiper.slideNext());
		await expect(
			activeSlide.getByRole('heading', {
				name: '2. Choose separation targets',
			}),
		).toBeVisible();
		await expect(
			ganzo.page.getByRole('heading', { name: 'Drumless' }),
		).toBeVisible();
	} finally {
		await ganzo.close();
	}
});

test('processes synthetic audio and reports separator progress', async () => {
	const ganzo = await launchGanzo({ syntheticSeparator: true });
	try {
		await ganzo.page.getByRole('button', { name: 'Choose audio' }).click();
		await expect(
			ganzo.page.getByRole('heading', { name: 'fixture.wav' }),
		).toBeVisible();
		await activateButton(ganzo.page, 'Use this audio');

		const drumlessCard = ganzo.page
			.getByRole('heading', { name: 'Drumless' })
			.locator('..');
		await drumlessCard
			.getByRole('button', { name: 'Choose' })
			.evaluate((button) => button.click());
		await expect(
			ganzo.page.getByRole('heading', { name: '3. Musician tools' }),
		).toBeVisible();
		await activateButton(ganzo.page, 'Continue');
		await expect(
			ganzo.page.getByRole('heading', {
				name: '4. Configure and export',
			}),
		).toBeVisible();
		await activateButton(ganzo.page, 'Choose output folder');

		await ganzo.page.evaluate(() => {
			window.__separatorProgress = [];
			window.audioApi.onBackendEvent((event) => {
				if (
					event.type === 'progress' &&
					typeof event.percent === 'number'
				) {
					window.__separatorProgress.push({
						stage: event.stage,
						percent: event.percent,
					});
				}
			});
		});
		await activateButton(ganzo.page, 'START');
		await expect(
			ganzo.page.getByRole('heading', { name: 'Export complete' }),
		).toBeVisible({ timeout: 30_000 });

		const progressEvents = await ganzo.page.evaluate(
			() => window.__separatorProgress,
		);
		const separationValues = progressEvents
			.filter((event) => event.stage === separationStage)
			.map((event) => event.percent);
		expect(separationValues.some((value) => value > 5 && value < 65)).toBe(
			true,
		);
		expect(separationValues.at(-1)).toBe(65);
		const trackOutputDirectory = path.join(
			ganzo.outputDirectory,
			'fixture',
		);
		expect(await fs.readdir(ganzo.outputDirectory)).toEqual(['fixture']);
		expect(await fs.readdir(trackOutputDirectory)).toEqual(
			expect.arrayContaining([
				'fixture-drums.wav',
				'fixture-no_drums.wav',
			]),
		);
	} finally {
		await ganzo.close();
	}
});

test('normalizes both high-precision progress passes into one range', async () => {
	const ganzo = await launchGanzo({ syntheticSeparator: true });
	try {
		await ganzo.page.getByRole('button', { name: 'Choose audio' }).click();
		await expect(
			ganzo.page.getByRole('heading', { name: 'fixture.wav' }),
		).toBeVisible();
		await activateButton(ganzo.page, 'Use this audio');

		const drumlessCard = ganzo.page
			.getByRole('heading', { name: 'Drumless' })
			.locator('..');
		await drumlessCard
			.getByRole('button', { name: 'Choose' })
			.evaluate((button) => button.click());
		await expect(
			ganzo.page.getByRole('heading', { name: '3. Musician tools' }),
		).toBeVisible();
		await activateButton(ganzo.page, 'Continue');
		await expect(
			ganzo.page.getByRole('heading', {
				name: '4. Configure and export',
			}),
		).toBeVisible();
		await ganzo.page.getByLabel('Profile').selectOption('precision');
		await expect(ganzo.page.getByLabel('Profile')).toHaveValue('precision');
		await activateButton(ganzo.page, 'Choose output folder');
		await ganzo.page.evaluate(() => {
			window.__separatorProgress = [];
			window.audioApi.onBackendEvent((event) => {
				if (
					event.type === 'progress' &&
					typeof event.percent === 'number'
				) {
					window.__separatorProgress.push({
						stage: event.stage,
						percent: event.percent,
					});
				}
			});
		});
		await activateButton(ganzo.page, 'START');
		await expect(
			ganzo.page.getByRole('heading', { name: 'Export complete' }),
		).toBeVisible({ timeout: 30_000 });

		const progressEvents = await ganzo.page.evaluate(
			() => window.__separatorProgress,
		);
		const separationValues = progressEvents
			.filter((event) => event.stage === separationStage)
			.map((event) => event.percent);
		expect(separationValues.length).toBeGreaterThan(1);
		expect(separationValues).toContain(35);
		expect(separationValues.at(-1)).toBe(65);
		expect(
			separationValues.every(
				(value, index) =>
					index === 0 || value >= separationValues[index - 1],
			),
		).toBe(true);
	} finally {
		await ganzo.close();
	}
});

test('keeps a YouTube cover within the media review layout', async () => {
	const ganzo = await launchGanzo({ mockYouTube: true });
	try {
		await ganzo.page
			.getByLabel('Or paste a YouTube URL')
			.fill('https://www.youtube.com/watch?v=fixture');
		await ganzo.page.getByRole('button', { name: 'Fetch audio' }).click();
		await expect(
			ganzo.page.getByRole('heading', { name: 'YouTube fixture' }),
		).toBeVisible();

		const thumbnail = ganzo.page.locator('.track-thumbnail');
		await expect(thumbnail).toBeVisible();
		const dimensions = await thumbnail.evaluate((image) => {
			const { width, height } = image.getBoundingClientRect();
			return {
				width,
				height,
				maxWidth: getComputedStyle(image).maxWidth,
				maxHeight: getComputedStyle(image).maxHeight,
				naturalWidth: image.naturalWidth,
			};
		});
		expect(dimensions.naturalWidth).toBe(2000);
		expect(dimensions.maxWidth).toBe('min(100%, 360px)');
		expect(dimensions.maxHeight).toBe('180px');
		expect(dimensions.width).toBeLessThanOrEqual(360);
		expect(dimensions.height).toBeLessThanOrEqual(180);
	} finally {
		await ganzo.close();
	}
});
