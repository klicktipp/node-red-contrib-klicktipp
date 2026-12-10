/**
 * Creates a Node-RED admin endpoint that always fetches fresh data.
 *
 * @param {object} RED - The Node-RED runtime object used to register HTTP routes and manage credentials.
 * @param {object} options - Endpoint configuration.
 * @param {string} options.endpoint - The HTTP admin route to register.
 * @param {function} options.fetchFunction - Async function that fetches data using stored credentials and config node.
 * @returns {void}
 */
function createApiEndpoint(RED, options) {
	RED.httpAdmin.get(options.endpoint, async (req, res) => {
		try {
			const configId = req.headers['config-id'];

			if (!configId) {
				return res.status(400).json({ error: 'Configuration is missing' });
			}

			const credentials = RED.nodes.getCredentials(configId);
			if (!credentials || !credentials.username || !credentials.password) {
				return res.status(400).json({ error: 'Credentials are missing' });
			}

			const configNode = RED.nodes.getNode(configId);
			const { username, password } = credentials;
			const data = await options.fetchFunction(username, password, configNode);

			return res.json(data);
		} catch (error) {
			// Log a redacted summary only. The full error object carries the request
			// body (account password) and headers (session cookie).
			console.error('[klicktipp] Error fetching data:', {
				endpoint: options.endpoint,
				status: error?.response?.status ?? error?.statusCode,
				message: error?.message,
			});
			return res.status(500).json({
				error: 'Failed to fetch data',
				message: error?.response?.data || error?.message,
			});
		}
	});
}

module.exports = createApiEndpoint;
