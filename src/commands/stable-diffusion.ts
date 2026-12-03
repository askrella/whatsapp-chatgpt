import { ICommandModule, ICommandDefinition, ICommandsMap } from "../types/commands";
import { Message, MessageMedia } from "whatsapp-web.js";
import * as cli from "../cli/ui";

export const StableDiffusionModule: ICommandModule = {
	key: "sd",
	register: (): ICommandsMap => {
		return {
			setModel,
			generate
		};
	}
};

// runwayml/stable-diffusion-v1-5 is no longer deployed on Hugging Face's hf-inference provider; this model is.
let model = "stabilityai/stable-diffusion-3-medium-diffusers";

// "!sd <prompt> --no <negative prompt>": everything after --no is what the image should not contain.
const parsePrompt = (valueStr: string = ""): { prompt: string; negativePrompt?: string } => {
	const separator = valueStr.match(/(?:^|\s)--no(?:\s|$)/);
	if (!separator || separator.index === undefined) {
		return { prompt: valueStr.trim() };
	}

	const negativePrompt = valueStr.slice(separator.index + separator[0].length).trim();
	return {
		prompt: valueStr.slice(0, separator.index).trim(),
		negativePrompt: negativePrompt || undefined
	};
};

const setModel: ICommandDefinition = {
	help: "<value> - Set the model to be used of Stable Diffusion (with huggingface)",
	hint: "stabilityai/stable-diffusion-3-medium-diffusers",
	data: model,
	execute: function (message: Message, valueStr?: string) {
		if (!valueStr) {
			message.reply(`Invalid value, please give a model name.`);
			return;
		}
		this.data = valueStr;
		model = valueStr;
		message.reply(`Updated model to ${this.data}`);
	}
};

const generate: ICommandDefinition = {
	help: "<prompt> [--no <negative prompt>] - Given the prompt, generate an image using Stable Diffusion (with huggingface)",
	hint: 'A magical and adventurous story about "The Littlest Pudu."',
	execute: async (message: Message, valueStr?: string) => {
		try {
			const start = Date.now();

			cli.print(`[Stable Diffusion] Received prompt from ${message.from}: ${valueStr}`);

			const huggingFaceAPIToken = process.env.HUGGINGFACE_API_TOKEN;

			if (!huggingFaceAPIToken) {
				throw new Error("[Stable Diffusion] Huggingface API token not found, set the HUGGINGFACE_API_TOKEN environment variable");
			}

			const { prompt, negativePrompt } = parsePrompt(valueStr);
			if (!prompt) {
				throw new Error("[Stable Diffusion] Please provide a prompt describing the image (before --no)");
			}

			// api-inference.huggingface.co was retired; this is the same hf-inference backend behind the Inference Providers router.
			const url = `https://router.huggingface.co/hf-inference/models/${model}`;
			const options = {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Authorization: `Bearer ${huggingFaceAPIToken}`
				},
				body: JSON.stringify({
					inputs: prompt,
					...(negativePrompt ? { parameters: { negative_prompt: negativePrompt } } : {}),
					options: {
						wait_for_model: true
					}
				})
			};
			const response = await fetch(url, options);
			const end = Date.now() - start;

			// Errors come back as JSON (or HTML); without this check they were forwarded to the chat as an "image".
			if (!response.ok) {
				const isJson = (response.headers.get("Content-Type") || "").includes("application/json");
				const reason = isJson ? (await response.json()).error : undefined;
				throw new Error(`[Stable Diffusion] Huggingface request failed (${response.status}): ${reason || response.statusText}`);
			}

			const imageBlob = await response.blob();
			const contentType = response.headers.get("Content-Type") || "image/jpeg";
			const buffer = Buffer.from(await imageBlob.arrayBuffer());
			const image = new MessageMedia(contentType, buffer.toString("base64"));

			cli.print(`[Stable Diffusion] Answer to ${message.from} | Huggingface request took ${end}ms`);

			message.reply(image);
		} catch (error: any) {
			console.error("An error occurred", error);
			message.reply("An error occurred, please contact the administrator. (" + error.message + ")");
		}
	}
};
