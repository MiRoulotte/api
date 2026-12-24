import { Resend } from "resend";
import type { AppBindings } from "../env";

export interface SendEmailInput {
    to: string | string[];
    subject: string;
    html: string;
    replyTo?: string;
}

export const sendEmail = async (env: AppBindings, input: SendEmailInput): Promise<void> => {
    const resend = new Resend(env.RESEND_API_KEY);
    const { error } = await resend.emails.send({
        from: env.EMAIL_FROM,
        to: input.to,
        subject: input.subject,
        html: input.html,
        ...(input.replyTo ? { replyTo: input.replyTo } : {})
    });

    if (error) {
        throw new Error(`Failed to send email: ${error.message}`);
    }
};
