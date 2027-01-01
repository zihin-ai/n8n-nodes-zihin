import {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	NodeConnectionTypes,
	NodeOperationError,
} from 'n8n-workflow';

import { validateBaseUrl, sanitizeApiError } from '../../utils/security';

export const MEDIA_TIMEOUT_DEFAULTS_MS = {
	transcribe: 395000,
	analyze: 185000,
	parse: 185000,
} as const;
export const MEDIA_TIMEOUT_MAX_MS = 900000;

// Up to 1.0.3 this field offered file types (csv, xlsx, pdf, docx). Workflows saved with one of them
// must not send it as a language. The server takes the two-letter code, so pt-BR is sent as pt.
const LANGUAGE_CODE = /^([a-z]{2})(?:[-_][a-z]{2})?$/i;

interface ZihinApiResponse {
	success: boolean;
	data?: Record<string, unknown>;
	error?: string;
	execution_time_ms?: number;
}

export class Zihin implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Zihin',
		name: 'zihin',
		hidden: true,
		icon: { light: 'file:zihin.svg', dark: 'file:zihin.svg' },
		usableAsTool: true,
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["resource"] + ": " + $parameter["operation"]}}',
		description: 'Process media with Zihin AI - Image Analysis, Audio Transcription, Document Parsing',
		defaults: {
			name: 'Zihin',
		},
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'zihinApi',
				required: true,
			},
		],
		properties: [

			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Image',
						value: 'image',
						description: 'Analyze images with Vision AI',
					},
					{
						name: 'Audio',
						value: 'audio',
						description: 'Transcribe audio files',
					},
					{
						name: 'Document',
						value: 'document',
						description: 'Parse and extract content from documents',
					},
				],
				default: 'image',
			},

			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: {
					show: {
						resource: ['image'],
					},
				},
				options: [
					{
						name: 'Analyze',
						value: 'analyze',
						description: 'Analyze image with Vision AI (GPT-4o or Claude)',
						action: 'Analyze image',
					},
				],
				default: 'analyze',
			},

			{
				displayName: 'Image',
				name: 'image',
				type: 'string',
				required: true,
				displayOptions: {
					show: {
						resource: ['image'],
						operation: ['analyze'],
					},
				},
				default: '',
				placeholder: 'https://example.com/image.jpg or data:image/png;base64,...',
				description: 'URL or base64 data URI of the image to analyze',
			},
			{
				displayName: 'Prompt',
				name: 'prompt',
				type: 'string',
				displayOptions: {
					show: {
						resource: ['image'],
						operation: ['analyze'],
					},
				},
				default: '',
				placeholder: 'Describe this image in detail',
				description: 'Instructions for the analysis. Leave empty for default description.',
			},
			{
				displayName: 'Additional Options',
				name: 'imageOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						resource: ['image'],
						operation: ['analyze'],
					},
				},
				options: [
					{
						displayName: 'Extract Text (OCR)',
						name: 'extractText',
						type: 'boolean',
						default: false,
						description: 'Whether to extract text from the image using OCR',
					},
					{
						displayName: 'Detail Level',
						name: 'detail',
						type: 'options',
						options: [
							{ name: 'Auto', value: 'auto' },
							{ name: 'Low', value: 'low' },
							{ name: 'High', value: 'high' },
						],
						default: 'auto',
						description: 'Level of detail for analysis. High uses more tokens.',
					},
					{
						displayName: 'Provider',
						name: 'provider',
						type: 'options',
						options: [
							{ name: 'Auto (Best Available)', value: 'auto' },
							{ name: 'OpenAI (GPT-4o)', value: 'openai' },
							{ name: 'Anthropic (Claude)', value: 'anthropic' },
						],
						default: 'auto',
						description: 'Which AI provider to use for analysis',
					},
				],
			},

			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: {
					show: {
						resource: ['audio'],
					},
				},
				options: [
					{
						name: 'Transcribe',
						value: 'transcribe',
						description: 'Transcribe audio to text',
						action: 'Transcribe audio',
					},
				],
				default: 'transcribe',
			},

			{
				displayName: 'Audio',
				name: 'audio',
				type: 'string',
				required: true,
				displayOptions: {
					show: {
						resource: ['audio'],
						operation: ['transcribe'],
					},
				},
				default: '',
				placeholder: 'https://example.com/audio.mp3 or data:audio/mp3;base64,...',
				description: 'URL or base64 data URI of the audio file',
			},
			{
				displayName: 'Additional Options',
				name: 'audioOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						resource: ['audio'],
						operation: ['transcribe'],
					},
				},
				options: [
					{
						displayName: 'Include Timestamps',
						name: 'includeTimestamps',
						type: 'boolean',
						default: false,
						description: 'Whether to add segment timestamps to the transcription',
					},
					{
						displayName: 'Language',
						name: 'language',
						type: 'options',
						options: [
							{ name: 'Default (Portuguese)', value: 'auto' },
							{ name: 'English', value: 'en' },
							{ name: 'French', value: 'fr' },
							{ name: 'German', value: 'de' },
							{ name: 'Italian', value: 'it' },
							{ name: 'Portuguese', value: 'pt' },
							{ name: 'Spanish', value: 'es' },
						],
						default: 'auto',
						description: 'Language spoken in the audio. Use an expression to send any other ISO 639-1 code.',
					},
					{
						displayName: 'Prompt Hint',
						name: 'promptHint',
						type: 'string',
						default: '',
						placeholder: 'Product names, technical terms',
						description: 'Context that helps the transcription recognize specific terms',
					},
				],
			},

			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: {
					show: {
						resource: ['document'],
					},
				},
				options: [
					{
						name: 'Parse',
						value: 'parse',
						description: 'Extract content from a document',
						action: 'Parse document',
					},
				],
				default: 'parse',
			},

			{
				displayName: 'Document',
				name: 'document',
				type: 'string',
				required: true,
				displayOptions: {
					show: {
						resource: ['document'],
						operation: ['parse'],
					},
				},
				default: '',
				placeholder: 'https://example.com/file.pdf or data:application/pdf;base64,...',
				description: 'URL or base64 data URI of the document (PDF, XLSX, CSV or DOCX)',
			},
			{
				displayName: 'Additional Options',
				name: 'documentOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						resource: ['document'],
						operation: ['parse'],
					},
				},
				options: [
					{
						displayName: 'Extract Mode',
						name: 'extractMode',
						type: 'options',
						options: [
							{ name: 'Full Content', value: 'text' },
							{ name: 'Tables Only (Excel, CSV)', value: 'tables' },
						],
						default: 'text',
						description: 'What to extract from the document',
					},
					{
						displayName: 'File Type',
						name: 'fileType',
						type: 'options',
						options: [
							{ name: 'Auto Detect', value: 'auto' },
							{ name: 'CSV', value: 'csv' },
							{ name: 'Excel (XLSX)', value: 'xlsx' },
							{ name: 'PDF', value: 'pdf' },
							{ name: 'Word (DOCX)', value: 'docx' },
						],
						default: 'auto',
						description: 'Type of document',
					},
					{
						displayName: 'Max Pages',
						name: 'maxPages',
						type: 'number',
						typeOptions: {
							minValue: 0,
							maxValue: 100,
						},
						default: 0,
						description: 'For PDFs: maximum pages to parse (0 = server default, 50 pages)',
					},
					{
						displayName: 'Sheet Name',
						name: 'sheetName',
						type: 'string',
						default: '',
						placeholder: 'Sheet1',
						description: 'For Excel files: specific sheet to parse (default: first sheet)',
					},
				],
			},

			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				options: [
					{
						displayName: 'Base URL Override',
						name: 'baseUrl',
						type: 'string',
						default: '',
						placeholder: 'https://llm.zihin.ai',
						description: 'Custom base URL for the API',
					},
					{
						displayName: 'Allow Custom Base URL',
						name: 'allowCustomBaseUrl',
						type: 'boolean',
						default: false,
						description: 'Whether to allow non-Zihin domain URLs',
					},
					{
						displayName: 'Allow Localhost (Dev Only)',
						name: 'allowLocalhost',
						type: 'boolean',
						default: false,
						description: 'Whether to allow localhost URLs for development',
					},
					{
						displayName: 'Timeout',
						name: 'timeout',
						type: 'number',
						typeOptions: {
							minValue: 0,
							maxValue: 900000,
						},
						default: 0,
						description: 'Request timeout in milliseconds, covering the whole request. 0 = automatic: just above the Zihin limit for each operation (transcribe 395s, image analyze and document parse 185s). A lower value can abort work the server is still processing and billing. Workflows created before this version saved 120000 here: remove the option to use the automatic value.',
					},
				],
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		const resource = this.getNodeParameter('resource', 0) as string;
		const operation = this.getNodeParameter('operation', 0) as string;

		const globalOptions = this.getNodeParameter('options', 0, {}) as {
			baseUrl?: string;
			allowCustomBaseUrl?: boolean;
			allowLocalhost?: boolean;
			timeout?: number;
		};

		const urlValidation = validateBaseUrl(globalOptions.baseUrl || '', {
			allowCustomDomains: globalOptions.allowCustomBaseUrl ?? false,
			allowLocalhost: globalOptions.allowLocalhost ?? false,
		});
		if (!urlValidation.valid) {
			throw new NodeOperationError(this.getNode(), `Invalid base URL: ${urlValidation.error}`);
		}
		const baseUrl = urlValidation.sanitizedUrl || 'https://llm.zihin.ai';

		const custom = Number(globalOptions.timeout);
		const timeout =
			Number.isFinite(custom) && custom > 0
				? Math.min(custom, MEDIA_TIMEOUT_MAX_MS)
				: MEDIA_TIMEOUT_DEFAULTS_MS[operation as keyof typeof MEDIA_TIMEOUT_DEFAULTS_MS] ??
					MEDIA_TIMEOUT_DEFAULTS_MS.transcribe;

		for (let i = 0; i < items.length; i++) {
			try {
				let endpoint = '';
				let body: Record<string, unknown> = {};

				if (resource === 'image' && operation === 'analyze') {
					endpoint = '/api/v3/media/image/public/analyze';

					const image = this.getNodeParameter('image', i) as string;
					const prompt = this.getNodeParameter('prompt', i, '') as string;
					const imageOptions = this.getNodeParameter('imageOptions', i, {}) as {
						extractText?: boolean;
						detail?: string;
						provider?: string;
					};

					body = {
						image,
						...(prompt && { prompt }),
						...(imageOptions.extractText && { extract_text: imageOptions.extractText }),
						...(imageOptions.detail && imageOptions.detail !== 'auto' && { detail: imageOptions.detail }),
						...(imageOptions.provider && imageOptions.provider !== 'auto' && { provider: imageOptions.provider }),
					};
				}

				// ============================================
				// AUDIO: Transcribe
				// ============================================
				else if (resource === 'audio' && operation === 'transcribe') {
					endpoint = '/api/v3/media/audio/public/transcribe';

					const audio = this.getNodeParameter('audio', i) as string;
					const audioOptions = this.getNodeParameter('audioOptions', i, {}) as {
						language?: string;
						includeTimestamps?: boolean;
						promptHint?: string;
					};

					const language = LANGUAGE_CODE.exec(audioOptions.language ?? '')?.[1].toLowerCase();

					body = {
						audio,
						...(language && { language }),
						...(audioOptions.includeTimestamps && { include_timestamps: audioOptions.includeTimestamps }),
						...(audioOptions.promptHint && { prompt_hint: audioOptions.promptHint }),
					};
				}

				// ============================================
				// DOCUMENT: Parse
				// ============================================
				else if (resource === 'document' && operation === 'parse') {
					endpoint = '/api/v3/media/document/public/parse';

					const document = this.getNodeParameter('document', i) as string;
					const documentOptions = this.getNodeParameter('documentOptions', i, {}) as {
						fileType?: string;
						extractMode?: string;
						sheetName?: string;
						maxPages?: number;
					};

					body = {
						document,
						...(documentOptions.fileType && documentOptions.fileType !== 'auto' && { file_type: documentOptions.fileType }),
						// 'all' was offered by earlier versions and is refused by the server; 'text' already includes tables.
						...(documentOptions.extractMode && { extract_mode: documentOptions.extractMode === 'all' ? 'text' : documentOptions.extractMode }),
						...(documentOptions.sheetName && { sheet_name: documentOptions.sheetName }),
						...(documentOptions.maxPages && documentOptions.maxPages > 0 && { max_pages: documentOptions.maxPages }),
					};
				}

				const response = (await this.helpers.httpRequestWithAuthentication.call(this, 'zihinApi', {
					method: 'POST',
					url: `${baseUrl}${endpoint}`,
					headers: {
						'Content-Type': 'application/json',
					},
					body,
					json: true,
					timeout,
					abortSignal: this.getExecutionCancelSignal?.(),
					returnFullResponse: true,
					ignoreHttpStatusErrors: true,
				})) as { statusCode: number; body: unknown };

				const ok = response.statusCode >= 200 && response.statusCode < 300;

				const result: ZihinApiResponse =
					response.body && typeof response.body === 'object'
						? (response.body as ZihinApiResponse)
						: { success: false, error: `HTTP ${response.statusCode}` };

				if (!ok || !result.success) {
					const sanitized = sanitizeApiError({
						error: result.error,
						message: result.error,
					});
					throw new NodeOperationError(this.getNode(), sanitized.message);
				}

				returnData.push({
					json: {
						...result.data,
						_meta: {
							success: result.success,
							execution_time_ms: result.execution_time_ms,
						},
					},
					pairedItem: { item: i },
				});

			} catch (error) {
				if (this.continueOnFail()) {
					const sanitized = sanitizeApiError(error);
					returnData.push({
						json: {
							error: sanitized.message,
							success: false,
						},
						pairedItem: { item: i },
					});
					continue;
				}

				throw new NodeOperationError(
					this.getNode(),
					error instanceof NodeOperationError ? error.message : sanitizeApiError(error).message,
					{ itemIndex: i },
				);
			}
		}

		return [returnData];
	}
}
