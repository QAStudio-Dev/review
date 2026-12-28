export type NavItem = {
	slug: string;
	href: string;
	title: string;
	file: string;
	description: string;
};

export const NAV: NavItem[] = [
	{
		slug: '',
		href: '/',
		title: 'Overview',
		file: 'docs/index.md',
		description:
			'Open-source advisory pull request review in GitHub Actions. Your coding agent, your API key.'
	},
	{
		slug: 'setup',
		href: '/setup',
		title: 'Setup',
		file: 'docs/setup.md',
		description: 'Add QA Studio Review with an agent prompt or the example caller workflow.'
	},
	{
		slug: 'setup-prompt',
		href: '/setup-prompt',
		title: 'Agent setup prompt',
		file: 'docs/setup-prompt.md',
		description: 'Prompt for Cursor, Claude Code, Codex, or Grok Build.'
	},
	{
		slug: 'agents',
		href: '/agents',
		title: 'Choose an agent',
		file: 'docs/agents.md',
		description: 'Configure Grok Build, Claude Code, or an OpenAI-compatible provider.'
	},
	{
		slug: 'releases',
		href: '/releases',
		title: 'Pin and releases',
		file: 'docs/releases.md',
		description: 'Pin the reusable workflow at @v0 or a full commit SHA.'
	},
	{
		slug: 'review-output',
		href: '/review-output',
		title: 'What a review looks like',
		file: 'docs/review-output.md',
		description: 'Progress comments, advisory summaries, coverage, and risk labels.'
	},
	{
		slug: 'learnings',
		href: '/learnings',
		title: 'Repo learnings',
		file: 'docs/learnings.md',
		description: 'Optional .qastudio/learnings notes that stay in the consumer repository.'
	},
	{
		slug: 'forks',
		href: '/forks',
		title: 'Forks and reruns',
		file: 'docs/forks.md',
		description: 'Manual fork review, SHA approval, and per-PR memory.'
	},
	{
		slug: 'policy',
		href: '/policy',
		title: 'Review policy',
		file: 'docs/policy.md',
		description: 'Optional .qastudio/review.yml settings, framework notes, and coverage.'
	},
	{
		slug: 'cli',
		href: '/cli',
		title: 'CLI',
		file: 'docs/cli.md',
		description: 'Preview and run QA Studio Review locally.'
	},
	{
		slug: 'trust',
		href: '/trust',
		title: 'Trust model',
		file: 'SECURITY.md',
		description: 'Secrets, file tools, and data flow for QA Studio Review.'
	},
	{
		slug: 'adding-an-agent',
		href: '/adding-an-agent',
		title: 'Custom agents',
		file: 'docs/adding-an-agent.md',
		description: 'Connect another agent with a trusted wrapper or built-in adapter.'
	},
	{
		slug: 'contributing',
		href: '/contributing',
		title: 'Contributing',
		file: 'docs/contributing.md',
		description: 'Add eval cases, improve adapters, and follow the release path.'
	}
];

export function navBySlug(slug: string): NavItem | undefined {
	return NAV.find((item) => item.slug === slug);
}
