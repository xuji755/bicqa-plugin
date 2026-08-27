window.__ModuleLoader__.load({
	id: "@dbaiops/bicqa-settings-ui",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react_jsx_runtime = require("react/jsx-runtime");
		let react = require("react");
		let _deepseek_ai_dsh_client_runtime_client = require("@deepseek-ai/dsh-client-runtime/client");
		//#region styles
		const css = ".bq-card{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-3);border-radius:12px;list-style:none;transition:border-color .16s,background .16s}.bq-card:hover{border-color:var(--dsw-alias-label-dimmed)}.bq-card-open{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-label-dimmed)}.bq-header{appearance:none;width:100%;font:inherit;color:inherit;text-align:left;cursor:pointer;background:0 0;border:0;border-radius:12px;align-items:center;gap:12px;padding:14px 16px;display:flex}.bq-header:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}.bq-head-text{flex-direction:column;flex:1;gap:4px;min-width:0;display:flex}.bq-name{color:var(--dsw-alias-label-primary);font-size:15px;font-weight:600;line-height:1.4}.bq-desc{color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:1.5}.bq-body{border-top:1px solid var(--dsw-alias-border-l2);margin:0 16px;padding-bottom:8px}.bq-field{flex-direction:column;gap:6px;padding:12px 0;display:flex}.bq-field+.bq-field{border-top:1px solid var(--dsw-alias-border-l2)}.bq-field-head{align-items:center;gap:8px;display:flex}.bq-label{min-width:0;color:var(--dsw-alias-label-primary);flex:1;font-size:13px;font-weight:500;line-height:1.5}.bq-badges{align-items:center;gap:8px;display:inline-flex}.bq-badge{white-space:nowrap;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary);border-radius:999px;padding:1px 8px;font-size:11px;font-weight:500;line-height:17px}.bq-badge-muted{white-space:nowrap;color:var(--dsw-alias-label-tertiary);border-radius:999px;padding:1px 8px;font-size:11px;line-height:17px}.bq-input{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-3);height:34px;font:inherit;color:var(--dsw-alias-label-primary);border-radius:8px;padding:0 12px;font-size:13px;line-height:1.5;width:100%;box-sizing:border-box;min-width:0}.bq-input:focus-visible{border-color:var(--dsw-alias-brand-primary);outline:none}.bq-input:disabled{color:var(--dsw-alias-label-tertiary);cursor:default}.bq-input-invalid{border-color:var(--dsw-alias-label-error)}.bq-invalid{color:var(--dsw-alias-label-error);margin:0;font-size:12px;line-height:1.5}.bq-hint{color:var(--dsw-alias-label-tertiary);margin:0;font-size:12px;line-height:1.5}.bq-footer{border-top:1px solid var(--dsw-alias-border-l2);justify-content:flex-end;align-items:center;gap:8px;padding:12px 0 4px;display:flex}.bq-failed{min-width:0;color:var(--dsw-alias-label-error);flex:1;margin:0;font-size:12px;line-height:1.5}.bq-btn,.bq-btn-primary{appearance:none;font:inherit;cursor:pointer;border:1px solid transparent;border-radius:8px;padding:5px 14px;font-size:13px;line-height:1.5}.bq-btn{border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);background:0 0}.bq-btn-primary{background:#2563eb;color:#fff}.bq-btn-primary:hover:not(:disabled){background:#1d4ed8}.bq-input-row{display:flex;gap:6px;align-items:center;width:100%}.bq-reveal{appearance:none;font:inherit;cursor:pointer;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);background:0 0;border-radius:8px;padding:5px 10px;font-size:12px;line-height:1.4;white-space:nowrap;flex:none}.bq-reveal:hover:not(:disabled){color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-label-dimmed)}.bq-reveal:disabled{cursor:default;opacity:.4}.bq-ok{min-width:0;color:#1a7f37;flex:1;margin:0;font-size:12px;line-height:1.5}.bq-btn:disabled,.bq-btn-primary:disabled{cursor:default;opacity:.5}.bq-pending{white-space:nowrap;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary);border-radius:999px;flex:none;padding:1px 8px;font-size:11px;font-weight:500;line-height:17px}.bq-readonly{color:var(--dsw-alias-label-tertiary);margin:12px 0 0;font-size:12px;line-height:1.5}";
		const tagId = "bicqa-settings-ui/card.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "bicqa-settings-ui";
			tag.dataset.pluginCss = tagId;
			tag.textContent = css;
			document.head.appendChild(tag);
		}
		//#endregion
		//#region field specs
		function numberField(field) {
			return {
				field,
				format: (value) => typeof value === "number" ? String(value) : "",
				parse: (text) => {
					const trimmed = text.trim();
					if (trimmed === "") return { kind: "clear" };
					const parsed = Number(trimmed);
					return Number.isFinite(parsed) ? { kind: "set", value: parsed } : void 0;
				}
			};
		}
		function textField(field) {
			return {
				field,
				format: (value) => typeof value === "string" ? value : "",
				parse: (text) => {
					const trimmed = text.trim();
					return trimmed === "" ? { kind: "clear" } : { kind: "set", value: trimmed };
				}
			};
		}
		function booleanField(field) {
			return {
				field,
				format: (value) => typeof value === "boolean" ? String(value) : "",
				parse: (text) => {
					const trimmed = text.trim().toLowerCase();
					if (trimmed === "") return { kind: "clear" };
					if (trimmed === "true" || trimmed === "false") return { kind: "set", value: trimmed === "true" };
					return void 0;
				}
			};
		}
		//#endregion
		//#region CardForm
		var CardForm = class {
			scope;
			specs;
			secretSpecs;
			staged = /* @__PURE__ */ new Map();
			listeners = /* @__PURE__ */ new Set();
			saving = false;
			failed = false;
			savedFlash = false;
			constructor(scope, specs, secrets = []) {
				this.scope = scope;
				this.specs = new Map(specs.map((spec) => [spec.field, spec]));
				this.secretSpecs = new Map(secrets.map((spec) => [spec.field, spec]));
				scope.subscribe(() => {
					this.publish();
				});
			}
			bind(project) {
				const store = (0, _deepseek_ai_dsh_client_runtime_client.createSnapshotStore)(project());
				this.listeners.add(() => {
					store.set(project());
				});
				return store;
			}
			shell() {
				const snapshot = this.scope.getSnapshot();
				const plan = this.plan();
				return {
					available: snapshot.status === "ready",
					writable: snapshot.writable,
					dirty: plan.length > 0,
					invalid: plan.some((item) => item.run === void 0),
					saving: this.saving,
					failed: this.failed,
					saved: this.savedFlash === true
				};
			}
			field(field) {
				const staged = this.staged.get(field);
				if (this.secretSpecs.has(field)) return {
					text: staged?.text ?? "",
					overridden: false,
					invalid: false
				};
				const spec = this.spec(field);
				if (staged === void 0) return {
					text: spec.format(this.sectionValue(field)),
					overridden: this.stored(field),
					invalid: false
				};
				const write = staged.clear ? { kind: "clear" } : spec.parse(staged.text);
				return {
					text: staged.text,
					overridden: write?.kind === "set",
					invalid: write === void 0
				};
			}
			actions() {
				return {
					edit: (field, text) => {
						this.stage(field, { text, clear: false });
					},
					resetField: (field) => {
						this.stage(field, { text: this.spec(field).format(this.baseValue(field)), clear: true });
					},
					save: () => {
						this.save();
					},
					discard: () => {
						if (this.staged.size === 0 && !this.failed) return;
						this.staged.clear();
						this.failed = false;
						this.savedFlash = false;
						this.publish();
					}
				};
			}
			async save() {
				const plan = this.plan();
				const writes = plan.flatMap((item) => item.run === void 0 ? [] : [item.run]);
				if (plan.length === 0 || this.saving || writes.length !== plan.length) return;
				this.saving = true;
				this.failed = false;
				this.savedFlash = false;
				this.publish();
				let landed = true;
				for (const write of writes) landed = await write() && landed;
				if (landed) this.staged.clear();
				this.saving = false;
				this.failed = !landed;
				this.savedFlash = landed;
				this.publish();
			}
			plan() {
				const plan = [];
				for (const [field, staged] of this.staged) {
					const secret = this.secretSpecs.get(field);
					if (secret !== void 0) {
						const value = staged.text.trim();
						if (value !== "") plan.push({ field, run: () => secret.write(value) });
						continue;
					}
					const spec = this.spec(field);
					if (staged.clear) {
						if (this.stored(field)) plan.push({ field, run: () => this.clear(field) });
						continue;
					}
					if (staged.text === spec.format(this.sectionValue(field))) continue;
					const write = spec.parse(staged.text);
					if (write === void 0) plan.push({ field, run: void 0 });
					else if (write.kind === "clear") plan.push({ field, run: () => this.clear(field) });
					else plan.push({ field, run: () => this.store(field, write.value) });
				}
				return plan;
			}
			async clear(field) {
				await this.scope.unset(field);
				return !this.stored(field);
			}
			async store(field, value) {
				await this.scope.set(field, value);
				return this.userLayer()?.[field] === value;
			}
			stage(field, edit) {
				this.staged.set(field, edit);
				this.failed = false;
				this.publish();
			}
			spec(field) {
				const spec = this.specs.get(field);
				if (spec === void 0) throw new Error(`plugin card has no field ${field}`);
				return spec;
			}
			snapshotOf() {
				return this.scope.getSnapshot();
			}
			sectionValue(field) {
				return this.snapshotOf().value?.[field];
			}
			baseValue(field) {
				return this.snapshotOf().base?.[field];
			}
			userLayer() {
				return this.snapshotOf().user;
			}
			stored(field) {
				const user = this.userLayer();
				return user !== void 0 && Object.hasOwn(user, field);
			}
			publish() {
				for (const listener of this.listeners) listener();
			}
		};
		//#endregion
		//#region field control
		function FieldControl(props) {
			const input = (0, react_jsx_runtime.jsx)("input", {
				id: props.id,
				name: props.id,
				className: props.invalid ? "bq-input-invalid bq-input" : "bq-input",
				type: props.secret ? "password" : "text",
				autoComplete: props.secret ? "new-password" : "off",
				"data-lpignore": props.secret ? "true" : void 0,
				value: props.text,
				placeholder: props.placeholder ?? "",
				disabled: props.disabled,
				onChange: (event) => { props.onEdit(event.target.value); }
			});
			return (0, react_jsx_runtime.jsxs)("div", {
				className: "bq-field",
				children: [
					(0, react_jsx_runtime.jsxs)("div", {
						className: "bq-field-head",
						children: [
							(0, react_jsx_runtime.jsx)("label", { className: "bq-label", htmlFor: props.id, children: props.label }),
							props.badge ? (0, react_jsx_runtime.jsx)("span", { className: props.badgeMuted ? "bq-badge-muted" : "bq-badge", children: props.badge }) : null
						]
					}),
					props.reveal ? (0, react_jsx_runtime.jsxs)("div", {
						className: "bq-input-row",
						children: [input, (0, react_jsx_runtime.jsx)("button", {
							type: "button", className: "bq-reveal", disabled: props.disabled,
							onClick: props.onToggleReveal, children: props.revealActive ? props.revealHideLabel : props.revealShowLabel
						})]
					}) : input,
					(0, react_jsx_runtime.jsx)("p", {
						className: props.invalid ? "bq-invalid" : "bq-hint",
						children: props.invalid ? props.invalidLabel : props.hint
					})
				]
			});
		}
		//#endregion
		//#region card
		function BicqaCard(props) {
			const [open, setOpen] = (0, react.useState)(false);
			const [showKey, setShowKey] = (0, react.useState)(false);
			const { t } = props;
			const state = props.useBicqaCard((snapshot) => snapshot);
			if (!state.available) return null;
			const blocked = !state.dirty || state.invalid || state.saving;
			const f = state.fields;
			const disabled = !state.writable;
			return (0, react_jsx_runtime.jsxs)("li", {
				className: "bq-card" + (open ? " bq-card-open" : ""),
				children: [
					(0, react_jsx_runtime.jsxs)("button", {
						type: "button",
						className: "bq-header",
						"aria-expanded": open,
						"aria-label": (open ? t("collapse") : t("expand")) + ": " + t("title"),
						onClick: () => { setOpen(!open); },
						children: [
							(0, react_jsx_runtime.jsxs)("span", {
								className: "bq-head-text",
								children: [
									(0, react_jsx_runtime.jsx)("span", { className: "bq-name", children: t("title") }),
									(0, react_jsx_runtime.jsx)("span", { className: "bq-desc", children: t("description") })
								]
							}),
							state.dirty ? (0, react_jsx_runtime.jsx)("span", { className: "bq-pending", children: t("unsaved") }) : null
						]
					}),
					open ? (0, react_jsx_runtime.jsxs)("div", {
						className: "bq-body",
						children: [
							!state.writable ? (0, react_jsx_runtime.jsx)("p", { className: "bq-readonly", role: "status", children: t("readOnly") }) : null,
							(0, react_jsx_runtime.jsx)(FieldControl, {
								id: "bicqa-settings-api-key", secret: !showKey, label: t("apiKeyLabel"), hint: t("apiKeyHint"),
								invalidLabel: t("invalidValue"), disabled, badge: t("apiKeyBadge"), ...f.apiKey,
								reveal: true, revealActive: showKey,
								revealShowLabel: t("showKey"), revealHideLabel: t("hideKey"),
								onToggleReveal: () => { setShowKey(!showKey); },
								onEdit: (text) => { props.edit("apiKey", text); }
							}),
							state.keySource ? (0, react_jsx_runtime.jsx)("p", {
								className: "bq-hint", role: "status",
								children: t("effectiveSource") + "：" + (state.keySource === "settings" ? t("fromSettings") : t("fromFile"))
							}) : null,
							(0, react_jsx_runtime.jsx)(FieldControl, {
								id: "bicqa-settings-base-url", label: t("baseUrlLabel"), hint: t("baseUrlHint"),
								invalidLabel: t("invalidValue"), disabled, ...f.baseUrl,
								onEdit: (text) => { props.edit("baseUrl", text); },
								onReset: () => { props.resetField("baseUrl"); }
							}),
							(0, react_jsx_runtime.jsx)(FieldControl, {
								id: "bicqa-settings-language", label: t("languageLabel"), hint: t("languageHint"),
								invalidLabel: t("invalidValue"), disabled, ...f.language,
								onEdit: (text) => { props.edit("language", text); }
							}),
							(0, react_jsx_runtime.jsx)(FieldControl, {
								id: "bicqa-settings-timeout", label: t("timeoutLabel"), hint: t("timeoutHint"),
								invalidLabel: t("invalidNumber"), disabled, ...f.timeoutMs,
								onEdit: (text) => { props.edit("timeoutMs", text); }
							}),
							(0, react_jsx_runtime.jsx)(FieldControl, {
								id: "bicqa-settings-output-dir", label: t("outputDirLabel"), hint: t("outputDirHint"),
								invalidLabel: t("invalidValue"), disabled, ...f.outputDir,
								onEdit: (text) => { props.edit("outputDir", text); }
							}),
							(0, react_jsx_runtime.jsx)(FieldControl, {
								id: "bicqa-settings-curl", label: t("curlLabel"), hint: t("curlHint"),
								invalidLabel: t("invalidValue"), disabled, ...f.curlPath,
								onEdit: (text) => { props.edit("curlPath", text); }
							}),
							(0, react_jsx_runtime.jsx)(FieldControl, {
								id: "bicqa-settings-max-bytes", label: t("maxBytesLabel"), hint: t("maxBytesHint"),
								invalidLabel: t("invalidNumber"), disabled, ...f.maxUploadBytes,
								onEdit: (text) => { props.edit("maxUploadBytes", text); }
							}),
							(0, react_jsx_runtime.jsx)(FieldControl, {
								id: "bicqa-settings-auto-dl", label: t("autoDlLabel"), hint: t("autoDlHint"),
								invalidLabel: t("invalidBoolean"), disabled, ...f.autoDownloadReports,
								onEdit: (text) => { props.edit("autoDownloadReports", text); }
							}),
							(0, react_jsx_runtime.jsxs)("div", {
								className: "bq-footer",
								children: [
									state.failed ? (0, react_jsx_runtime.jsx)("p", { className: "bq-failed", role: "status", children: t("saveFailed") }) : null,
									state.saved ? (0, react_jsx_runtime.jsx)("p", { className: "bq-ok", role: "status", children: t("saved") }) : null,
									(0, react_jsx_runtime.jsx)("button", {
										type: "button", className: "bq-btn", disabled: !state.dirty || state.saving,
										onClick: props.discard, children: t("discard")
									}),
									(0, react_jsx_runtime.jsx)("button", {
										type: "button", className: "bq-btn-primary", disabled: blocked,
										onClick: props.save, children: t(state.saving ? "saving" : "save") || "保存"
									})
								]
							})
						]
					}) : null
				]
			});
		}
		//#endregion
		//#region controller
		var BicqaCardController = class {
			form;
			store;
			scope;
			constructor(scope) {
				this.scope = scope;
				this.form = new CardForm(scope, [
					textField("apiKey"),
					textField("baseUrl"),
					textField("language"),
					numberField("timeoutMs"),
					textField("outputDir"),
					textField("curlPath"),
					numberField("maxUploadBytes"),
					booleanField("autoDownloadReports")
				], []);
				this.store = this.form.bind(() => this.projection());
			}
			projection() {
				const snapshot = this.form.snapshotOf();
				const displayKey = (snapshot.value && typeof snapshot.value.apiKeyDisplay === "string" && snapshot.value.apiKeyDisplay !== "") ? snapshot.value.apiKeyDisplay : null;
				const keySource = (snapshot.value && typeof snapshot.value.apiKeySource === "string") ? snapshot.value.apiKeySource : null;
				const apiKeyField = this.form.field("apiKey");
				// 字段回显当前生效密钥（可能来自配置文件而非设置层）：设置层为空时用插件发布的 apiKeyDisplay
				const apiKey = (apiKeyField.text === "" && displayKey !== null) ? { ...apiKeyField, text: displayKey, fromStored: true } : apiKeyField;
				return {
					...this.form.shell(),
					displayKey,
					keySource,
					fields: {
						apiKey,
						baseUrl: this.form.field("baseUrl"),
						language: this.form.field("language"),
						timeoutMs: this.form.field("timeoutMs"),
						outputDir: this.form.field("outputDir"),
						curlPath: this.form.field("curlPath"),
						maxUploadBytes: this.form.field("maxUploadBytes"),
						autoDownloadReports: this.form.field("autoDownloadReports")
					}
				};
			}
			inject() {
				return { hooks: { bicqaCard: this.store }, ...this.form.actions() };
			}
		};
		//#endregion
		//#region locales
		const en = {
			title: "BIC-QA plugin",
			description: "API key and connection settings for BIC-QA knowledge Q&A / report analysis.",
			expand: "Show settings", collapse: "Hide settings", save: "Save", saving: "Saving…",
			discard: "Discard", unsaved: "Unsaved", readOnly: "This deployment stores settings read-only.",
			saveFailed: "The deployment did not accept these values; they were left for you to correct.",
			invalidValue: "Enter a value, or leave blank to use the default.",
			invalidNumber: "Enter a number, or leave blank to use the default.",
			invalidBoolean: "Enter true or false, or leave blank to use the default.",
			apiKeyLabel: "API key (required)", apiKeyHint: "Required. BIC-QA API key (starts with sk-). Shows the currently effective key (masked by default; click Show for plaintext). If empty, BIC-QA tools are disabled. Edit and save to change it.", apiKeyBadge: "Required",
			showKey: "Show", hideKey: "Hide", saved: "Saved ✓",
			effectiveSource: "Effective source", fromSettings: "settings", fromFile: "config file",
			baseUrlLabel: "API base URL", baseUrlHint: "Leave blank to use https://api.bic-qa.com",
			languageLabel: "Language", languageHint: "Answer language, e.g. zh-CN",
			timeoutLabel: "Request timeout (ms)", timeoutHint: "Default 300000",
			outputDirLabel: "Report output dir", outputDirHint: "Relative to the config file dir, e.g. bicqa-reports",
			curlLabel: "curl executable", curlHint: "Default: curl.exe (Windows) / curl (Linux/macOS)",
			maxBytesLabel: "Upload cap (bytes)", maxBytesHint: "Default 20971520 (20 MB)",
			autoDlLabel: "Auto-download reports", autoDlHint: "true or false; default true"
		};
		const zh = {
			title: "BIC-QA 插件",
			description: "BIC-QA 知识问答 / 报告分析的 API Key 与连接配置。",
			expand: "展开设置", collapse: "收起设置", save: "保存", saving: "保存中…",
			discard: "放弃修改", unsaved: "未保存", readOnly: "本部署的设置为只读。",
			saveFailed: "本部署没有接受这些值，已保留供你修改。",
			invalidValue: "请填写；留空表示使用默认值。",
			invalidNumber: "请填数字；留空表示使用默认值。",
			invalidBoolean: "请填 true 或 false；留空表示使用默认值。",
			apiKeyLabel: "API Key（必填）", apiKeyHint: "必填。BIC-QA 密钥（sk- 开头），为空则 BIC-QA 功能不启用。此处回显当前生效的密钥（默认脱敏，点「显示」看明文）；修改后保存即生效。", apiKeyBadge: "必填",
			showKey: "显示", hideKey: "隐藏", saved: "已保存 ✓",
			effectiveSource: "生效来源", fromSettings: "设置界面", fromFile: "配置文件",
			baseUrlLabel: "API 基础地址", baseUrlHint: "留空使用 https://api.bic-qa.com",
			languageLabel: "回答语言", languageHint: "如 zh-CN",
			timeoutLabel: "请求超时（毫秒）", timeoutHint: "默认 300000",
			outputDirLabel: "报告输出目录", outputDirHint: "相对配置文件目录，如 bicqa-reports",
			curlLabel: "curl 可执行文件", curlHint: "默认 curl.exe（Windows）/ curl（Linux/macOS）",
			maxBytesLabel: "上传上限（字节）", maxBytesHint: "默认 20971520（20MB）",
			autoDlLabel: "自动下载报告", autoDlHint: "true 或 false；默认 true"
		};
		//#endregion
		//#region apply
		const NS = "bicqa-settings-ui";
		const inject = ["slots", "locale", "settingsScope"];
		function apply(ctx) {
			const t = ctx.locale.bind(NS);
			ctx.effect(() => ctx.locale.register(NS, { zh, en }), "bicqa-settings-ui: dictionaries");
			const controller = new BicqaCardController(ctx.settingsScope.bind({ namespace: "bicqa" }));
			ctx.slots.inject("settings.plugin.item", function* () {
				yield ctx.slots.register({
					name: "settings.plugin.item",
					key: "bicqa",
					locale: NS,
					inject: () => controller.inject()
				}, BicqaCard);
			});
		}
		//#endregion
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
