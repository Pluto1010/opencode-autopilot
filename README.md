# 🚀 OpenCode Autopilot

OpenCode Autopilot is an intelligent, state-of-the-art agent that controls an OpenCode session on your behalf. By following your instructions, the autopilot autonomously navigates, interacts, and acts within OpenCode to streamline your workflow and execute complex tasks seamlessly without manual intervention.

## ✨ Features

- **Autonomous Session Control:** Hands-free driving of your OpenCode environment.
- **Instruction-Driven Execution:** Simply provide your goals, and the autopilot handles the execution details.
- **AI-Powered Backend:** Leverages local LLMs via Ollama to plan and execute tasks.
- **Robust Integration:** Built on top of the official `@opencode-ai/sdk`.

## 📋 Requirements

Before getting started, ensure you have the following prerequisites installed and running:

- **Node.js** (v18 or higher recommended)
- **npm** (comes with Node.js)
- A reachable, running instance of **OpenCode**
- A reachable, running instance of **Ollama** (providing the AI capabilities)

## 🛠️ Installation

1. Clone the repository and navigate to the root directory:
   ```bash
   git clone <repository-url>
   cd opencode-autopilot
   ```

2. Install the necessary dependencies:
   ```bash
   npm install
   ```

## ⚙️ Configuration

1. Create your local configuration file by copying the provided example:
   ```bash
   cp config.example.json config.json
   ```

2. Open `config.json` and update the connection details for your OpenCode and Ollama instances:
   ```json
   {
     "opencode": {
       "url": "http://<YOUR_OPENCODE_IP>:<PORT>/"
     },
     "ollama": {
       "url": "http://<YOUR_OLLAMA_IP>:<PORT>"
     }
   }
   ```

## 🚀 Usage

To launch the autopilot, simply run:

```bash
npm start
```

This will initialize the agent. From there, you can provide it with instructions, and it will begin operating your OpenCode session on your behalf.

## 🧪 Development & Testing

This project uses TypeScript and Jest. To run the automated test suite, use:

```bash
npm test
```
