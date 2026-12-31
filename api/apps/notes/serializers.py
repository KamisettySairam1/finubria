from rest_framework import serializers

from .models import Note


class NoteSerializer(serializers.ModelSerializer):
    title = serializers.CharField(max_length=200, allow_blank=True, required=False, default="")
    body = serializers.CharField(allow_blank=True, required=False, default="")
    color = serializers.ChoiceField(
        choices=Note.Color.choices,
        required=False,
        default=Note.Color.DEFAULT,
    )
    char_count = serializers.SerializerMethodField()
    word_count = serializers.SerializerMethodField()

    class Meta:
        model = Note
        fields = [
            "id",
            "title",
            "body",
            "color",
            "is_pinned",
            "char_count",
            "word_count",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "char_count", "word_count", "created_at", "updated_at"]

    def get_char_count(self, obj: Note) -> int:
        return len(obj.body or "")

    def get_word_count(self, obj: Note) -> int:
        text = (obj.body or "").strip()
        return len(text.split()) if text else 0

    def validate(self, attrs):
        instance = self.instance
        title = attrs.get("title", instance.title if instance else "") or ""
        body = attrs.get("body", instance.body if instance else "") or ""
        # Require at least some content when creating a note
        if instance is None and not title.strip() and not body.strip():
            raise serializers.ValidationError("Add a title or write something in your note before saving.")
        return attrs
